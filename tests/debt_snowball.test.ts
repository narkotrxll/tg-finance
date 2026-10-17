import { describe, it, expect, beforeEach } from "vitest";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { DebtSnowballItem } from "@bublik/core/engine/types.js";
import { createDatabase } from "../src/db/index.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { createDebtsKeyboard, createSnowballKeyboard } from "../src/bot/keyboards.js";
import { t } from "@bublik/core/i18n/translations.js";

describe("Debt Snowball & Avalanche Calculator", () => {
  let financeService: FinanceService;
  const testUserId = "user_snowball_test";

  beforeEach(() => {
    const conn = createDatabase(":memory:");
    initDatabaseTables(conn.sqlite);
    financeService = new FinanceService(conn.db);
  });

  describe("FinanceEngine.calculateDebtSnowballPlan", () => {
    const mockDebts: DebtSnowballItem[] = [
      { id: 1, name: "Кредит PS5", monthlyAmount: 249900, totalBalance: 1500000, dueDayOfMonth: 10 },
      { id: 2, name: "Кредит на вр шлем", monthlyAmount: 214900, totalBalance: 800000, dueDayOfMonth: 5 },
      { id: 3, name: "Кредит Телевизор", monthlyAmount: 240000, totalBalance: 1200000, dueDayOfMonth: 10 },
    ];

    it("should calculate snowball plan sorted by smallest balance first", () => {
      const plan = FinanceEngine.calculateDebtSnowballPlan({
        debts: mockDebts,
        freeDisposableIncomeCents: 1935200, // 19 352 UAH
        strategy: "snowball",
      });

      expect(plan.strategy).toBe("snowball");
      expect(plan.debts.length).toBe(3);

      // Snowball order: VR шлем (8000), Телевизор (12000), PS5 (15000)
      expect(plan.debts[0].name).toBe("Кредит на вр шлем");
      expect(plan.debts[1].name).toBe("Кредит Телевизор");
      expect(plan.debts[2].name).toBe("Кредит PS5");

      // Total monthly debt service = 2149 + 2400 + 2499 = 7048 UAH = 704800 cents
      expect(plan.totalMonthlyDebtCents).toBe(704800);
      expect(plan.fullPayoffMonthlyBoostCents).toBe(704800);
      expect(plan.fullPayoffDailyBoostCents).toBe(Math.round(704800 / 30));

      // Milestones validation
      expect(plan.milestones.length).toBe(3);

      // Milestone 1 (VR шлем)
      const m1 = plan.milestones[0];
      expect(m1.step).toBe(1);
      expect(m1.debtName).toBe("Кредит на вр шлем");
      expect(m1.monthlyFreedCents).toBe(214900);
      expect(m1.cumulativeFreedMonthlyCents).toBe(214900);
      expect(m1.dailyBudgetBoostCents).toBe(Math.round(214900 / 30));
      expect(m1.newMonthlyDisposableCents).toBe(1935200 + 214900);

      // Milestone 2 (Телевизор)
      const m2 = plan.milestones[1];
      expect(m2.step).toBe(2);
      expect(m2.debtName).toBe("Кредит Телевизор");
      expect(m2.cumulativeFreedMonthlyCents).toBe(214900 + 240000);
      expect(m2.newMonthlyDisposableCents).toBe(1935200 + 214900 + 240000);

      // Milestone 3 (PS5)
      const m3 = plan.milestones[2];
      expect(m3.step).toBe(3);
      expect(m3.debtName).toBe("Кредит PS5");
      expect(m3.cumulativeFreedMonthlyCents).toBe(704800);
      expect(m3.newMonthlyDisposableCents).toBe(1935200 + 704800); // 26 400 UAH
    });

    it("should calculate avalanche plan sorted by largest balance first", () => {
      const plan = FinanceEngine.calculateDebtSnowballPlan({
        debts: mockDebts,
        freeDisposableIncomeCents: 1935200,
        strategy: "avalanche",
      });

      expect(plan.strategy).toBe("avalanche");
      // Avalanche order: PS5 (15000), Телевизор (12000), VR шлем (8000)
      expect(plan.debts[0].name).toBe("Кредит PS5");
      expect(plan.debts[1].name).toBe("Кредит Телевизор");
      expect(plan.debts[2].name).toBe("Кредит на вр шлем");
      expect(plan.totalMonthlyDebtCents).toBe(704800);
    });

    it("should calculate debt crusher acceleration cushions", () => {
      const plan = FinanceEngine.calculateDebtSnowballPlan({
        debts: mockDebts,
        freeDisposableIncomeCents: 2000000, // 20 000 UAH
      });

      // Moderate (15%): 3 000 UAH = 300000 cents
      expect(plan.accelerationSavingsCents.moderateMode).toBe(300000);
      // Hardcore (35%): 7 000 UAH = 700000 cents
      expect(plan.accelerationSavingsCents.hardcoreMode).toBe(700000);
    });
  });

  describe("FinanceService.getDebtSnowballPlan integration", () => {
    it("should return null if user has no debts", async () => {
      await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 3000000,
      });

      const plan = await financeService.getDebtSnowballPlan(testUserId);
      expect(plan).toBeNull();
    });

    it("should return valid snowball plan when debts are present", async () => {
      await financeService.setIncome({
        userId: testUserId,
        monthlyIncomeCents: 4400000, // 44 000 UAH
      });

      await financeService.addFixedObligation({
        userId: testUserId,
        name: "Кредит на вр шлем",
        amountCents: 214900,
        category: "debt",
        dueDayOfMonth: 5,
        totalBalanceCents: 850000,
      });

      await financeService.addFixedObligation({
        userId: testUserId,
        name: "Кредит Телевизор",
        amountCents: 240000,
        category: "debt",
        dueDayOfMonth: 10,
        totalBalanceCents: 1200000,
      });

      // Non-debt fixed obligation should not be included in debt snowball
      await financeService.addFixedObligation({
        userId: testUserId,
        name: "Оренда квартири",
        amountCents: 1500000,
        category: "housing",
        dueDayOfMonth: 1,
      });

      const plan = await financeService.getDebtSnowballPlan(testUserId, "snowball");
      expect(plan).not.toBeNull();
      expect(plan!.debts.length).toBe(2);
      expect(plan!.debts[0].name).toBe("Кредит на вр шлем");
      expect(plan!.debts[1].name).toBe("Кредит Телевизор");
      expect(plan!.totalMonthlyDebtCents).toBe(214900 + 240000);
    });
  });

  describe("Keyboards & i18n", () => {
    it("createDebtsKeyboard should contain snowball calculator button", () => {
      const kb = createDebtsKeyboard(
        [{ id: 1, userId: "u", name: "Credit", amount: 1000, dueDayOfMonth: 1, category: "debt", totalBalance: null }],
        "en"
      );
      const json = JSON.stringify(kb);
      expect(json).toContain("debts:snowball:snowball");
    });

    it("createSnowballKeyboard should switch strategy", () => {
      const kbSnowball = createSnowballKeyboard("en", "snowball");
      expect(JSON.stringify(kbSnowball)).toContain("debts:snowball:avalanche");

      const kbAvalanche = createSnowballKeyboard("uk", "avalanche");
      expect(JSON.stringify(kbAvalanche)).toContain("debts:snowball:snowball");
    });

    it("should render multilingual messages properly", () => {
      const ruTitle = t("ru", "debts_snowball_title", { strategy: "Snowball" });
      expect(ruTitle).toContain("ПЛАНИРОВЩИК ЗАКРЫТИЯ ДОЛГОВ");

      const ukTitle = t("uk", "debts_snowball_title", { strategy: "Snowball" });
      expect(ukTitle).toContain("ПЛАНУВАЛЬНИК ЗАКРИТТЯ БОРГІВ");
    });
  });
});
