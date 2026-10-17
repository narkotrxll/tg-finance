import { Bot } from "grammy";
import { env } from "../config/env.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { CooldownManager } from "../scheduler/cooldown.js";
import { MonobankSyncScheduler } from "../scheduler/monobank_sync.js";
import { registerCommandHandlers } from "./handlers/commands.js";
import { registerExpenseHandler } from "./handlers/expenses.js";
import { registerCallbackHandlers } from "./handlers/callbacks.js";
import { createImpulseExpiredKeyboard, createMainMenuKeyboard } from "./keyboards.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { LoginAttemptLimiter, passwordsMatch } from "../security/auth.js";
import { householdMiddleware } from "./household-context.js";
import { parseInviteCode } from "./handlers/views/family.js";
import {
  SupportedLanguage,
  escapeMarkdown,
  formatMinutes,
  languageFromTelegram,
  t,
} from "@bublik/core/i18n/translations.js";

export function createBot(
  token: string,
  financeService: FinanceService,
  cooldownManager: CooldownManager,
  monobankScheduler?: MonobankSyncScheduler
) {
  const bot = new Bot(token);

  // Global error handler
  bot.catch((err) => {
    console.error("Unhandled bot error:", err);
  });

  // Setup cool-down notification sender
  cooldownManager.setHandler(async (cooldown) => {
    const tx = await financeService.getTransaction(cooldown.transactionId);
    if (!tx || tx.status !== "pending_approval") {
      return;
    }

    const profile = await financeService.getProfile(tx.userId);
    const currency = profile?.currency || "UAH";
    const lang = (profile?.language as SupportedLanguage) || "en";

    const message = t(lang, "cooldown_expired", {
      minutes: formatMinutes(env.COOLDOWN_MINUTES),
      amount: FinanceEngine.formatCents(tx.amount, currency),
      item: escapeMarkdown(tx.itemName),
    });

    await bot.api.sendMessage(cooldown.chatId, message, {
      parse_mode: "Markdown",
      reply_markup: createImpulseExpiredKeyboard(tx.id, lang),
    });
  });

  // Every update is tied to its shared budget (household) before anything else runs
  bot.use(householdMiddleware(financeService));

  // Access control middleware: optional Telegram ID allowlist, then optional password.
  // Family members invited by an allowed user and the holder of a valid invite link get in too.
  const allowedUserIds = new Set(env.ALLOWED_USER_IDS);
  const requiredPassword = env.BOT_PASSWORD?.trim() || "";

  if (allowedUserIds.size > 0 || requiredPassword) {
    const loginLimiter = new LoginAttemptLimiter();

    bot.use(async (ctx, next) => {
      const userId = ctx.from?.id ? String(ctx.from.id) : "";
      if (!userId) {
        return;
      }
      const lang = languageFromTelegram(ctx.from?.language_code);

      if (await financeService.household.isMemberOfAnyHousehold(userId)) {
        return next();
      }
      const inviteCode = parseInviteCode(ctx.message?.text);
      if (inviteCode && (await financeService.household.isInviteUsable(inviteCode))) {
        return next();
      }

      if (allowedUserIds.size > 0 && !allowedUserIds.has(userId)) {
        if (ctx.callbackQuery) {
          await ctx.answerCallbackQuery({ text: "⛔" });
          return;
        }
        await ctx.reply(t(lang, "access_denied", { userId }), { parse_mode: "Markdown" });
        return;
      }

      if (!requiredPassword || (await financeService.isUserAuthorized(userId))) {
        return next();
      }

      if (ctx.callbackQuery) {
        await ctx.answerCallbackQuery({ text: t(lang, "auth_callback_locked"), show_alert: true });
        return;
      }

      const lockedMinutes = loginLimiter.lockedMinutesLeft(userId);
      if (lockedMinutes > 0) {
        await ctx.reply(t(lang, "auth_locked", { minutes: lockedMinutes }), { parse_mode: "Markdown" });
        return;
      }

      // Check if user is attempting to authenticate
      const text = ctx.message?.text?.trim() || "";
      let enteredPassword = "";

      if (text.startsWith("/auth")) {
        enteredPassword = text.replace(/^\/auth\s*/, "").trim();
      } else if (!text.startsWith("/")) {
        enteredPassword = text;
      }

      if (!enteredPassword) {
        await ctx.reply(t(lang, "auth_required"), { parse_mode: "Markdown" });
        return;
      }

      // Right or wrong, the message may contain the password — remove it from the chat history.
      await ctx.deleteMessage().catch(() => {});

      if (passwordsMatch(enteredPassword, requiredPassword)) {
        loginLimiter.reset(userId);
        await financeService.authorizeUser(userId);
        await ctx.reply(t(lang, "auth_success"), {
          parse_mode: "Markdown",
          reply_markup: createMainMenuKeyboard(lang),
        });
        return;
      }

      const attemptsLeft = loginLimiter.registerFailure(userId);
      const reply =
        attemptsLeft > 0
          ? t(lang, "auth_wrong_password", { left: attemptsLeft })
          : t(lang, "auth_locked", { minutes: loginLimiter.lockMinutes });
      await ctx.reply(reply, { parse_mode: "Markdown" });
    });
  }

  // Register handlers
  registerCommandHandlers(bot, financeService);
  registerExpenseHandler(bot, financeService, cooldownManager, monobankScheduler);
  registerCallbackHandlers(bot, financeService, cooldownManager, monobankScheduler);

  return bot;
}
