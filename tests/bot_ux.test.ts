import { describe, it, expect, beforeEach } from "vitest";
import { createDatabase } from "../src/db/index.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { DigestManager } from "../src/scheduler/digests.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BOT_COMMANDS, registerCommandMenu } from "../src/bot/commands-menu.js";
import { escapeMarkdown, formatMinutes, t } from "@bublik/core/i18n/translations.js";
import { isCancelText, isMenuButton } from "../src/bot/handlers/menu-buttons.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { MonobankService } from "@bublik/core/services/monobank.js";

describe("Telegram command menu", () => {
  it("offers the same commands in every language", () => {
    const en = BOT_COMMANDS.en.map((c) => c.command);
    expect(BOT_COMMANDS.uk.map((c) => c.command)).toEqual(en);
    expect(BOT_COMMANDS.ru.map((c) => c.command)).toEqual(en);
  });

  it("sends the menu to Telegram only when it changed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tg-finance-menu-"));
    const stateFile = path.join(dir, ".command-menu");
    let calls = 0;
    const api = { setMyCommands: async () => (calls++, true) } as any;

    try {
      expect(await registerCommandMenu(api, { stateFile, botId: "111" })).toBe("updated");
      expect(calls).toBe(3);
      expect(await registerCommandMenu(api, { stateFile, botId: "111" })).toBe("unchanged");
      expect(calls).toBe(3);
      // Another bot token -> the menu must be sent again
      expect(await registerCommandMenu(api, { stateFile, botId: "222" })).toBe("updated");
      expect(calls).toBe(6);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("respects Telegram limits for command names and descriptions", () => {
    for (const list of Object.values(BOT_COMMANDS)) {
      for (const { command, description } of list) {
        expect(command).toMatch(/^[a-z0-9_]{1,32}$/);
        expect(description.length).toBeGreaterThanOrEqual(3);
        expect(description.length).toBeLessThanOrEqual(256);
      }
    }
  });
});

describe("Formatting helpers", () => {
  it("formats cool-down minutes", () => {
    expect(formatMinutes(15)).toBe("15");
    expect(formatMinutes(0.5)).toBe("0.5");
    expect(formatMinutes(1.25)).toBe("1.3");
  });

  it("escapes Markdown in user-provided names", () => {
    expect(escapeMarkdown("my_item *best*")).toBe("my\\_item \\*best\\*");
  });

  it("uses the configured cool-down length in the expiry message", () => {
    const message = t("ru", "cooldown_expired", { minutes: "30", amount: "500 грн", item: "суши" });
    expect(message).toContain("30 мин");
    expect(message).toContain("суши");
    expect(message).not.toContain("15");
  });
});

describe("Profile language and digests", () => {
  let financeService: FinanceService;
  let digests: DigestManager;

  beforeEach(async () => {
    const conn = createDatabase(":memory:");
    initDatabaseTables(conn.sqlite);
    financeService = new FinanceService(conn.db);
    digests = new DigestManager(financeService);
  });

  it("creates a profile in the given language and keeps it on later income updates", async () => {
    await financeService.setIncome({ userId: "u", monthlyIncomeCents: 5000000, language: "uk" });
    expect((await financeService.getProfile("u"))?.language).toBe("uk");

    await financeService.setIncome({ userId: "u", monthlyIncomeCents: 6000000, language: "en" });
    expect((await financeService.getProfile("u"))?.language).toBe("uk");
  });

  it("builds morning and evening digests in the user's language", async () => {
    await financeService.setIncome({ userId: "uk_user", monthlyIncomeCents: 3000000, language: "uk" });
    await financeService.setIncome({ userId: "en_user", monthlyIncomeCents: 3000000, language: "en" });

    const ukMorning = await digests.buildMorningDigest("uk_user");
    expect(ukMorning).toContain("Доброго ранку");
    const enMorning = await digests.buildMorningDigest("en_user");
    expect(enMorning).toContain("Good morning");

    const ukEvening = await digests.buildEveningDigest("uk_user");
    expect(ukEvening).toContain("ВЕЧІРНІЙ ПІДСУМОК");
    expect(ukEvening).toContain("Ліміт дотримано");
  });

  it("returns null for users without a profile", async () => {
    expect(await digests.buildMorningDigest("nobody")).toBeNull();
  });
});

describe("Reply keyboard and cancel detection", () => {
  it("recognizes menu buttons in every language and older short labels", () => {
    expect(isMenuButton("📊 Status & Limit", "menu_status")).toBe(true);
    expect(isMenuButton("📊 Статус і ліміт", "menu_status")).toBe(true);
    expect(isMenuButton("📊 Статус и лимит", "menu_status")).toBe(true);
    expect(isMenuButton("📊 Статус", "menu_status")).toBe(true);
    expect(isMenuButton("📜 История", "menu_history")).toBe(true);
    expect(isMenuButton("кофе 80", "menu_status")).toBe(false);
    expect(isMenuButton("📊 Status & Limit", "menu_goals")).toBe(false);
  });

  it("recognizes cancel words and the cancel button text", () => {
    for (const text of ["cancel", "Отмена", "скасувати", "❌ Cancel", "❌ Скасувати", "❌ Отмена"]) {
      expect(isCancelText(text)).toBe(true);
    }
    expect(isCancelText("кофе 80")).toBe(false);
  });
});

describe("Categories and Monobank names", () => {
  it("has localized titles for every category Monobank can assign", () => {
    expect(FinanceEngine.getCategoryMeta("housing_utilities", "uk").title).toBe("Комуналка та зв'язок");
    expect(FinanceEngine.getCategoryMeta("subscriptions", "en").title).toBe("Subscriptions");
    expect(FinanceEngine.getCategoryMeta("clothing", "en").title).toBe("Clothes & Shoes");
    expect(MonobankService.mapMccToCategory(5651, "")).toBe("clothes");
  });

  it("names detected Monobank loans in the user's language", () => {
    const detected = MonobankService.detectCreditsAndInstallments({
      accounts: [{ id: "a", name: "Black", creditLimit: 1000000, balance: 400000 }],
      statementItems: [],
      existingDebts: [],
      lang: "en",
    });
    expect(detected[0].name).toBe("Credit limit (Black)");
  });
});
