import { describe, it, expect, beforeEach } from "vitest";
import { FinanceService } from "../src/engine/service.js";
import { translations, t, DEFAULT_LANGUAGE, SupportedLanguage } from "../src/i18n/translations.js";
import {
  createMainMenuKeyboard,
  createLanguageKeyboard,
  createSettingsKeyboard,
  createSavingsModeKeyboard,
} from "../src/bot/keyboards.js";
import { initDatabaseTables } from "../src/db/migrate.js";
import { createDatabase } from "../src/db/index.js";

describe("i18n & Clear Status Limits Presentation", () => {
  let financeService: FinanceService;
  const testUserId = "user_i18n_test_101";

  beforeEach(async () => {
    const conn = createDatabase(":memory:");
    initDatabaseTables(conn.sqlite);
    financeService = new FinanceService(conn.db);
  });

  describe("Translation System (translations.ts)", () => {
    it("should have 'en' as default language", () => {
      expect(DEFAULT_LANGUAGE).toBe("en");
    });

    it("should contain complete dictionaries for en, uk, and ru with identical keys", () => {
      const enKeys = Object.keys(translations.en).sort();
      const ukKeys = Object.keys(translations.uk).sort();
      const ruKeys = Object.keys(translations.ru).sort();

      expect(enKeys).toEqual(ukKeys);
      expect(enKeys).toEqual(ruKeys);
      expect(enKeys.length).toBeGreaterThanOrEqual(40);
    });

    it("should correctly substitute template parameters in t()", () => {
      const enResult = t("en", "status_daily_spend_now", {
        remaining: "450 UAH",
        allowance: "500 UAH",
      });
      expect(enResult).toContain("450 UAH");
      expect(enResult).toContain("500 UAH");
      expect(enResult).toContain("Available today");

      const ruResult = t("ru", "status_daily_spend_now", {
        remaining: "450 UAH",
        allowance: "500 UAH",
      });
      expect(ruResult).toContain("450 UAH");
      expect(ruResult).toContain("Доступно сегодня");

      const ukResult = t("uk", "status_daily_spend_now", {
        remaining: "450 UAH",
        allowance: "500 UAH",
      });
      expect(ukResult).toContain("450 UAH");
      expect(ukResult).toContain("Доступно сьогодні");
    });
  });

  describe("Profile Language Persistence in FinanceService", () => {
    it("should default newly created profile to 'en'", async () => {
      const profile = await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 6000000,
        paydayScheduleType: "monthly",
        paydayDayOfMonth: 1,
      });

      expect(profile.language).toBe("en");

      const telemetry = await financeService.getFinancialTelemetry(testUserId);
      expect(telemetry?.language).toBe("en");
    });

    it("should update language to Ukrainian ('uk')", async () => {
      await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 6000000,
        paydayScheduleType: "monthly",
        paydayDayOfMonth: 1,
      });

      const updated = await financeService.setLanguage(testUserId, "uk");
      expect(updated.language).toBe("uk");

      const telemetry = await financeService.getFinancialTelemetry(testUserId);
      expect(telemetry?.language).toBe("uk");
    });

    it("should update language to Russian ('ru')", async () => {
      await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 6000000,
        paydayScheduleType: "monthly",
        paydayDayOfMonth: 1,
      });

      const updated = await financeService.setLanguage(testUserId, "ru");
      expect(updated.language).toBe("ru");

      const telemetry = await financeService.getFinancialTelemetry(testUserId);
      expect(telemetry?.language).toBe("ru");
    });
  });

  describe("Keyboards Localization", () => {
    it("should generate persistent main menu keyboard matching language", () => {
      const enMenu = createMainMenuKeyboard("en");
      // Grammy Keyboard JSON structure
      const enJson = JSON.stringify(enMenu);
      expect(enJson).toContain("Status & Limit");
      expect(enJson).toContain("Analytics");
      expect(enJson).toContain("Goals & Piggy Banks");
      expect(enJson).toContain("My Debts");

      const ukMenu = createMainMenuKeyboard("uk");
      const ukJson = JSON.stringify(ukMenu);
      expect(ukJson).toContain("Статус і ліміт");
      expect(ukJson).toContain("Аналітика");
      expect(ukJson).toContain("Скарбнички та цілі");

      const ruMenu = createMainMenuKeyboard("ru");
      const ruJson = JSON.stringify(ruMenu);
      expect(ruJson).toContain("Статус и лимит");
      expect(ruJson).toContain("Аналитика");
      expect(ruJson).toContain("Копилки и цели");
    });

    it("should render language selector keyboard with correct checkmark", () => {
      const langKbEn = createLanguageKeyboard("en");
      const jsonEn = JSON.stringify(langKbEn);
      expect(jsonEn).toContain("English ✓");
      expect(jsonEn).toContain("set_lang:en");
      expect(jsonEn).toContain("set_lang:uk");
      expect(jsonEn).toContain("set_lang:ru");

      const langKbUk = createLanguageKeyboard("uk");
      const jsonUk = JSON.stringify(langKbUk);
      expect(jsonUk).toContain("Українська ✓");

      const langKbRu = createLanguageKeyboard("ru");
      const jsonRu = JSON.stringify(langKbRu);
      expect(jsonRu).toContain("Русский ✓");
    });

    it("should render settings keyboard reflecting chosen language", async () => {
      const profileEn = await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 6000000,
        paydayScheduleType: "monthly",
        paydayDayOfMonth: 1,
      });

      const kbEn = createSettingsKeyboard(profileEn);
      const jsonEn = JSON.stringify(kbEn);
      expect(jsonEn).toContain("English");
      expect(jsonEn).toContain("menu:language");

      await financeService.setLanguage(testUserId, "uk");
      const profileUk = (await financeService.getProfile(testUserId))!;
      const kbUk = createSettingsKeyboard(profileUk);
      const jsonUk = JSON.stringify(kbUk);
      expect(jsonUk).toContain("Українська");
      expect(jsonUk).toContain("menu:language");
    });

    it("should render savings mode keyboard with language and checkmark", () => {
      const kb = createSavingsModeKeyboard("moderate", "uk");
      const json = JSON.stringify(kb);
      expect(json).toContain("Помірна");
      expect(json).toContain("✓");
    });
  });

  describe("Clear Status Limits Presentation (Non-jargon DSTS & Savings Modes)", () => {
    it("should properly calculate daily budget and savings buffer under moderate mode (-15%)", async () => {
      await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 6000000, // 60 000 UAH
        paydayScheduleType: "monthly",
        paydayDayOfMonth: 1,
      });

      // Add fixed bill: 15 000 UAH
      await financeService.addFixedObligation({
        userId: testUserId,
        name: "Rent",
        amountCents: 1500000,
        category: "housing",
        dueDayOfMonth: 5,
      });

      // Set moderate savings mode (-15%)
      await financeService.setSavingsMode(testUserId, "moderate", null);

      const telemetry = await financeService.getFinancialTelemetry(testUserId);
      expect(telemetry).not.toBeNull();

      // Free disposable = 60 000 - 15 000 = 45 000 UAH (4 500 000 cents)
      expect(telemetry!.freeDisposableIncome).toBe(4500000);

      // Savings buffer = 15% of 4 500 000 = 675 000 cents (6 750 UAH)
      expect(telemetry!.savingsBufferCents).toBe(675000);

      // Effective remaining for daily living = 4 500 000 - 675 000 = 3 825 000 cents
      // DSTS should be calculated based on 3 825 000 cents divided by days, NOT full 4 500 000
      expect(telemetry!.dailySafeToSpend).toBeLessThan(
        Math.floor(telemetry!.freeDisposableIncome / Math.max(1, telemetry!.daysUntilPayday))
      );

      // Verify human-friendly headline string
      const headline = t(telemetry!.language, "status_daily_headline");
      expect(headline).toBe("🎯 *HOW MUCH YOU CAN SPEND TODAY:*");

      const dailySpendPrompt = t(telemetry!.language, "status_daily_spend_now", {
        remaining: "1 275 UAH",
        allowance: "1 275 UAH",
      });
      expect(dailySpendPrompt).toContain("Available today: *1 275 UAH*");

      // Verify savings mode explanation is crystal clear
      const savingsExplanation = t(telemetry!.language, "status_savings_mode_note", {
        mode: t(telemetry!.language, "mode_moderate_name"),
        buffer: "6 750 UAH",
      });
      expect(savingsExplanation).toContain("Reserved cushion: *6 750 UAH*");
      expect(savingsExplanation).toContain("Your daily budget is already adjusted to keep these savings safe");
    });
  });
});
