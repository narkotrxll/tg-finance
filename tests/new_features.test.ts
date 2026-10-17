import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { fallbackParseExpense } from "../src/llm/parser.js";

describe("New Features: Biweekly, Goals, Extra Income, Undo, What-If & Stats", () => {
  let sqlite: Database.Database;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let financeService: FinanceService;

  beforeEach(() => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    db = drizzle(sqlite, { schema });
    financeService = new FinanceService(db as any);
  });

  afterEach(() => {
    sqlite.close();
  });

  describe("1. Biweekly Payday Cycle Calculation (Every 14 Days)", () => {
    it("should calculate exact days remaining for biweekly schedule from anchor date", () => {
      // Anchor: 2026-09-01 (Tuesday)
      // Cycle 1: 2026-09-01 to 2026-09-15
      // Current date: 2026-09-05 (Saturday, 10 days remaining until 2026-09-15)
      const currentDate = new Date(2026, 8, 5); // Sep 5, 2026
      const info = FinanceEngine.calculateDaysUntilPayday(currentDate, null, {
        scheduleType: "biweekly",
        anchorDateStr: "2026-09-01",
      });

      expect(info.scheduleType).toBe("biweekly");
      expect(info.daysRemaining).toBe(10);
      expect(info.currentPeriodStartDate.getDate()).toBe(1);
      expect(info.nextPaydayDate.getDate()).toBe(15);
    });

    it("should advance to next 14-day cycle when date passes first cycle", () => {
      // Current date: 2026-09-18 (Friday, between Sep 15 and Sep 29)
      const currentDate = new Date(2026, 8, 18);
      const info = FinanceEngine.calculateDaysUntilPayday(currentDate, null, {
        scheduleType: "biweekly",
        anchorDateStr: "2026-09-01",
      });

      expect(info.scheduleType).toBe("biweekly");
      expect(info.daysRemaining).toBe(11);
      expect(info.currentPeriodStartDate.getDate()).toBe(15);
      expect(info.nextPaydayDate.getDate()).toBe(29);
    });
  });

  describe("2. Twice Monthly Cycle (e.g. 15th and Last Day)", () => {
    it("should handle twice monthly payments correctly", () => {
      // Current date: Sep 5. First payday: Sep 15. Second: Sep 30.
      const currentDate = new Date(2026, 8, 5);
      const info = FinanceEngine.calculateDaysUntilPayday(currentDate, 15, {
        scheduleType: "twice_monthly",
        secondDayOfMonth: 0, // 0 = last day
      });

      expect(info.scheduleType).toBe("twice_monthly");
      expect(info.daysRemaining).toBe(10); // 15 - 5
      expect(info.nextPaydayDate.getDate()).toBe(15);
    });
  });

  describe("3. Financial Goals (Target Piggy Banks)", () => {
    it("should create and deposit money into a goal independently", async () => {
      const userId = "test_user_goals";
      await financeService.setIncome({
        userId,
        monthlyIncomeCents: 5000000,
      });

      const goal = await financeService.createGoal({
        userId,
        name: "MacBook Pro",
        targetAmountCents: 8000000, // 80 000 UAH
      });

      expect(goal.name).toBe("MacBook Pro");
      expect(goal.targetAmount).toBe(8000000);
      expect(goal.currentAmount).toBe(0);

      // Deposit 15 000 UAH
      const updated = await financeService.depositToGoal(goal.id, userId, 1500000);
      expect(updated?.currentAmount).toBe(1500000);

      const goalsList = await financeService.getGoals(userId);
      expect(goalsList.length).toBe(1);
      expect(goalsList[0].currentAmount).toBe(1500000);
    });
  });

  describe("4. Extra Income / Bonuses", () => {
    it("should increase free disposable income when extra income is recorded", async () => {
      const userId = "test_user_extra";
      await financeService.setIncome({
        userId,
        monthlyIncomeCents: 3000000, // 30 000 UAH
        paydayDayOfMonth: 0, // floating month
      });

      const telemetryBefore = await financeService.getFinancialTelemetry(userId);
      expect(telemetryBefore?.freeDisposableIncome).toBe(3000000);

      // Add 10 000 UAH bonus
      await financeService.addExtraIncome({
        userId,
        amountCents: 1000000,
        source: "Квартальная премия",
      });

      const telemetryAfter = await financeService.getFinancialTelemetry(userId);
      expect(telemetryAfter?.extraIncomesInPeriod).toBe(1000000);
      expect(telemetryAfter?.freeDisposableIncome).toBe(4000000);
      expect(telemetryAfter?.dailySafeToSpend).toBeGreaterThan(telemetryBefore!.dailySafeToSpend);
    });
  });

  describe("5. Undo / Cancel Mistaken Transaction", () => {
    it("should revert transaction amount from daily budget on undo", async () => {
      const userId = "test_user_undo";
      await financeService.setIncome({
        userId,
        monthlyIncomeCents: 3000000,
        paydayDayOfMonth: 0,
      });

      // Create and approve a purchase of 500 UAH (50000 cents)
      const tx = await financeService.createPendingTransaction({
        userId,
        amountCents: 50000,
        itemName: "Тестовая покупка",
        category: "fun_food",
      });

      await financeService.approveTransaction(tx.id);

      const telemetryAfterBuy = await financeService.getFinancialTelemetry(userId);
      expect(telemetryAfterBuy?.todaySpent).toBe(50000);

      // Undo transaction
      const reverted = await financeService.undoTransaction(tx.id, userId);
      expect(reverted?.status).toBe("cancelled_mistake");

      const telemetryAfterUndo = await financeService.getFinancialTelemetry(userId);
      expect(telemetryAfterUndo?.todaySpent).toBe(0);
    });
  });

  describe("6. What-If Simulation Parser", () => {
    it("should parse 'что если купить...' as a simulation without error", () => {
      const parsed = fallbackParseExpense("что если купить наушники за 3000 грн");
      expect(parsed).not.toBeNull();
      expect(parsed?.isExpense).toBe(true);
      expect(parsed?.isWhatIf).toBe(true);
      expect(parsed?.amountCents).toBe(300000);
      expect(parsed?.item).toContain("наушники");
    });

    it("should parse '/sim 450 пицца' as a simulation", () => {
      const parsed = fallbackParseExpense("/sim 450 пицца");
      expect(parsed).not.toBeNull();
      expect(parsed?.isExpense).toBe(true);
      expect(parsed?.isWhatIf).toBe(true);
      expect(parsed?.amountCents).toBe(45000);
      expect(parsed?.item).toBe("пицца");
    });
  });

  describe("7. Category Analytics & Progress Bar", () => {
    it("should aggregate transactions by category correctly", async () => {
      const userId = "test_user_stats";
      await financeService.setIncome({
        userId,
        monthlyIncomeCents: 5000000,
      });

      const tx1 = await financeService.createPendingTransaction({
        userId,
        amountCents: 20000,
        itemName: "Суши",
        category: "fun_food",
      });
      await financeService.approveTransaction(tx1.id);

      const tx2 = await financeService.createPendingTransaction({
        userId,
        amountCents: 30000,
        itemName: "Продукты",
        category: "groceries",
      });
      await financeService.approveTransaction(tx2.id);

      const { stats, totalSpent } = await financeService.getCategoryStatistics(userId);
      expect(totalSpent).toBe(50000);
      expect(stats.length).toBe(2);

      // Verify progress bar rendering
      const bar = FinanceEngine.renderProgressBar(60, 10);
      expect(bar).toBe("██████░░░░ 60%");
    });
  });
});
