import path from "node:path";
import { env } from "./config/env.js";
import { db, sqlite } from "./db/index.js";
import { initSecretKey } from "@bublik/core/security/secrets.js";
import { checkLlmConnection } from "./llm/client.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { wizardStore } from "./bot/wizard.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { CooldownManager } from "./scheduler/cooldown.js";
import { DigestManager } from "./scheduler/digests.js";
import { MonobankSyncScheduler } from "./scheduler/monobank_sync.js";
import { createBot } from "./bot/bot.js";
import { registerCommandMenu } from "./bot/commands-menu.js";
import { monobankWebhookPath, startHttpServer } from "./server/http.js";
import { createApiHandler } from "./server/api.js";
import { createStaticHandler, findWebappDir } from "./server/static.js";
import { setMiniAppMenuButton } from "./bot/webapp-link.js";
import { SupportedLanguage } from "@bublik/core/i18n/translations.js";

async function main() {
  console.log("==================================================");
  console.log("🛡️  ANTI-IMPULSE FINANCIAL TELEGRAM BOT STARTING");
  console.log("==================================================");

  // 0. Refuse to run with the example password copied from .env.example
  if (env.BOT_PASSWORD?.trim() === "your_secret_password_here") {
    console.error(
      "❌ BOT_PASSWORD still has the example value from .env.example.\n" +
        "   Set your own password in .env or leave it empty."
    );
    process.exit(1);
  }

  // 1. Initialize SQLite tables & indexes
  console.log("📦 Initializing database tables...");
  initDatabaseTables(sqlite);
  wizardStore.attach(sqlite);
  console.log("✅ Database initialized successfully.");

  // 1b. Encryption key for bank tokens stored in the database
  const keyFilePath = path.join(path.dirname(path.resolve(env.DATABASE_URL)), ".encryption-key");
  const keySource = initSecretKey({ envKey: env.ENCRYPTION_KEY, keyFilePath });
  if (keySource === "generated") {
    console.log(
      `🔐 Generated a new encryption key: ${keyFilePath}\n` +
        "   Back it up together with the database — without it linked bank cards must be re-added."
    );
  }

  // 2. Initialize domain services
  const financeService = new FinanceService(db);
  const migratedTokens = await financeService.encryptLegacyMonobankTokens();
  if (migratedTokens > 0) {
    console.log(`🔐 Encrypted ${migratedTokens} Monobank token(s) that were stored in plain text.`);
  }

  // Access mode summary
  if (env.ALLOWED_USER_IDS.length > 0) {
    console.log(`🔒 Access: only Telegram IDs ${env.ALLOWED_USER_IDS.join(", ")}`);
  } else if (env.BOT_PASSWORD?.trim()) {
    console.log("🔒 Access: password-protected (BOT_PASSWORD)");
  } else {
    console.log(
      "⚠️  Access: open to anyone who finds the bot. Set ALLOWED_USER_IDS or BOT_PASSWORD in .env to restrict it."
    );
  }

  // AI mode diagnostics (never blocks the bot: it works without an LLM)
  await checkLlmConnection();
  const cooldownManager = new CooldownManager(db, env.COOLDOWN_MINUTES);
  const digestManager = new DigestManager(financeService);
  const monobankScheduler = new MonobankSyncScheduler(financeService);

  // 3. Start background cool-down worker
  console.log(`⏱️  Starting Cool-down Manager (barrier: ${env.COOLDOWN_MINUTES} min)...`);
  cooldownManager.start(5000);

  // 4. Initialize Telegram Bot
  const bot = createBot(env.TELEGRAM_BOT_TOKEN, financeService, cooldownManager, monobankScheduler);

  // 5. Setup Digest Notification Sender (every member of a household gets the summary)
  digestManager.setHandler(async (householdId, message) => {
    for (const memberId of await financeService.household.getMemberIds(householdId)) {
      try {
        await bot.api.sendMessage(memberId, message, { parse_mode: "Markdown" });
      } catch (err) {
        console.error(`Error sending scheduled digest to user ${memberId}:`, err);
      }
    }
  });

  console.log("⏰ Starting Scheduled Digest Manager (morning 09:00 & evening 22:00)...");
  digestManager.start(60000);

  // 6. Setup Monobank Instant Alert Notification Sender & Start Poller
  monobankScheduler.setNotificationSender(async (userId, message, keyboard) => {
    try {
      await bot.api.sendMessage(userId, message, { parse_mode: "Markdown", reply_markup: keyboard });
    } catch (err) {
      console.error(`Error sending Monobank alert to user ${userId}:`, err);
    }
  });

  // 6b. Optional HTTP server when this computer has a public HTTPS address:
  //     instant card notifications (Monobank webhook) and the Mini App
  let httpServer: Awaited<ReturnType<typeof startHttpServer>> | null = null;
  if (env.PUBLIC_URL) {
    try {
      const webappDir = findWebappDir();
      httpServer = await startHttpServer({
        host: env.HTTP_HOST,
        port: env.HTTP_PORT,
        onMonobankWebhook: (payload) => monobankScheduler.handleWebhook(payload),
        handleApi: createApiHandler({
          financeService,
          botToken: env.TELEGRAM_BOT_TOKEN,
          access: { allowedUserIds: new Set(env.ALLOWED_USER_IDS), password: env.BOT_PASSWORD?.trim() || "" },
          getBotUsername: () => (bot.isInited() ? bot.botInfo.username : null),
        }),
        serveStatic: createStaticHandler(webappDir),
      });
      monobankScheduler.setWebhookUrl(`${env.PUBLIC_URL}${monobankWebhookPath()}`);
      console.log(`🌐 Web server on http://${env.HTTP_HOST}:${env.HTTP_PORT} (public: ${env.PUBLIC_URL})`);
      console.log(
        webappDir
          ? `📱 Mini App: ${env.PUBLIC_URL}/app/`
          : "⚠️  Mini App files not found — run `npm run build` to build them."
      );
    } catch (err: any) {
      console.error(`⚠️  Could not start the webhook server (${err?.message || err}). Falling back to polling.`);
    }
  }

  monobankScheduler.start();

  // 7. Graceful shutdown handler
  const shutdown = async (signal: string) => {
    console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);
    cooldownManager.stop();
    digestManager.stop();
    monobankScheduler.stop();
    httpServer?.close();
    try {
      await bot.stop();
    } catch {
      // Ignore if bot was not running
    }
    sqlite.close();
    console.log("👋 Shutdown complete.");
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  // 7. Start bot if token is configured
  if (
    !env.TELEGRAM_BOT_TOKEN ||
    env.TELEGRAM_BOT_TOKEN === "dummy_token_for_tests" ||
    env.TELEGRAM_BOT_TOKEN.startsWith("123456789:")
  ) {
    console.log(
      "⚠️  Notice: TELEGRAM_BOT_TOKEN is not configured or using dummy placeholder.\n" +
        "   Set a valid token in .env to connect to Telegram.\n" +
        "   The system, database engine, formulas, and scheduler are fully initialized."
    );
  } else {
    console.log("🚀 Connecting to Telegram Bot API...");
    const menuStateFile = path.join(path.dirname(path.resolve(env.DATABASE_URL)), ".command-menu");
    await registerCommandMenu(bot.api, {
      stateFile: menuStateFile,
      botId: env.TELEGRAM_BOT_TOKEN.split(":")[0],
    }).catch((err) => {
      console.warn("⚠️  Could not set the Telegram command menu:", err?.message || err);
    });
    await bot.start({
      onStart: (botInfo) => {
        console.log(`✅ Anti-Impulse Bot online as @${botInfo.username}!`);
        // "💰 Budget" button next to the message field: default for everyone, localized for known members
        if (env.PUBLIC_URL) {
          (async () => {
            await setMiniAppMenuButton(bot.api, "en");
            for (const profile of await financeService.getAllProfiles()) {
              if (!(await financeService.household.isActiveBudget(profile.userId))) continue;
              for (const memberId of await financeService.household.getMemberIds(profile.userId)) {
                await setMiniAppMenuButton(bot.api, (profile.language as SupportedLanguage) || "en", memberId);
              }
            }
          })().catch((err) => console.warn("⚠️  Could not set the Mini App menu button:", err?.message || err));
        }
      },
    });
  }
}

main().catch((err) => {
  console.error("❌ Fatal application startup error:", err);
  process.exit(1);
});
