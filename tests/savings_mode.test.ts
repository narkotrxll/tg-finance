import { describe, it, expect, beforeEach } from "vitest";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { createDatabase } from "../src/db/index.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";

describe("Savings Modes & Limit Regulation", () => {
  describe("FinanceEngine: calculateDailyBudgetAndBuffer", () => {
    const freeDisposableTotal = 3000000; // 30 000 UAH
    const remainingFreeDisposable = 2000000; // 20 000 UAH
    const daysRemaining = 20;

    it("should calculate Normal mode (100% disposable distributed, 0 buffer)", () => {
      const result = FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal,
        remainingFreeDisposable,
        daysRemaining,
        savingsMode: "normal",
      });

      // 20 000 / 20 = 1 000 UAH / day
      expect(result.dailyLimit).toBe(100000); // 1 000 UAH
      expect(result.savingsBufferCents).toBe(0);
    });

    it("should calculate Moderate mode (15% reserved buffer)", () => {
      const result = FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal,
        remainingFreeDisposable,
        daysRemaining,
        savingsMode: "moderate",
      });

      // Buffer = 15% of 30 000 = 4 500 UAH (450 000 cents)
      // Available for daily = 20 000 - 4 500 = 15 500 UAH (1 550 000 cents)
      // Daily limit = 15 500 / 20 = 775 UAH (77 500 cents)
      expect(result.savingsBufferCents).toBe(450000);
      expect(result.dailyLimit).toBe(77500);
    });

    it("should calculate Hardcore mode (35% reserved buffer)", () => {
      const result = FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal,
        remainingFreeDisposable,
        daysRemaining,
        savingsMode: "hardcore",
      });

      // Buffer = 35% of 30 000 = 10 500 UAH (1 050 000 cents)
      // Available for daily = 20 000 - 10 500 = 9 500 UAH (950 000 cents)
      // Daily limit = 9 500 / 20 = 475 UAH (47 500 cents)
      expect(result.savingsBufferCents).toBe(1050000);
      expect(result.dailyLimit).toBe(47500);
    });

    it("should calculate Custom mode when limit is within safe budget", () => {
      const customDailyLimitCents = 50000; // 500 UAH / day

      const result = FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal,
        remainingFreeDisposable,
        daysRemaining,
        savingsMode: "custom",
        customDailyLimitCents,
      });

      // Daily limit = 500 UAH
      // Days remaining = 20 -> will spend 10 000 UAH
      // Buffer = 20 000 - 10 000 = 10 000 UAH (1 000 000 cents)
      expect(result.dailyLimit).toBe(50000);
      expect(result.savingsBufferCents).toBe(1000000);
    });

    it("should clamp Custom mode limit when requested limit exceeds max safe daily", () => {
      const customDailyLimitCents = 250000; // 2 500 UAH / day, but max safe is 1 000 UAH

      const result = FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal,
        remainingFreeDisposable,
        daysRemaining,
        savingsMode: "custom",
        customDailyLimitCents,
      });

      // Clamped to max safe daily: 1 000 UAH (100 000 cents)
      expect(result.dailyLimit).toBe(100000);
      expect(result.savingsBufferCents).toBe(0);
    });
  });

  describe("FinanceEngine: calculateWeeklyMetrics", () => {
    it("should calculate weekly limit as 7x daily limit and track remaining", () => {
      const dailyLimit = 80000; // 800 UAH
      const weeklySpent = 150000; // 1 500 UAH

      const result = FinanceEngine.calculateWeeklyMetrics(dailyLimit, weeklySpent);

      // Weekly limit = 800 * 7 = 5 600 UAH (560 000 cents)
      // Remaining = 5 600 - 1 500 = 4 100 UAH (410 000 cents)
      expect(result.weeklyLimit).toBe(560000);
      expect(result.weeklyRemaining).toBe(410000);
    });

    it("should clamp weekly remaining to 0 if spent exceeds weekly limit", () => {
      const dailyLimit = 50000; // 500 UAH -> 3 500 UAH / week
      const weeklySpent = 400000; // 4 000 UAH

      const result = FinanceEngine.calculateWeeklyMetrics(dailyLimit, weeklySpent);

      expect(result.weeklyLimit).toBe(350000);
      expect(result.weeklyRemaining).toBe(0);
    });
  });

  describe("FinanceService Integration: Savings Mode Persistence", () => {
    let service: FinanceService;

    beforeEach(() => {
      const connection = createDatabase(":memory:");
      initDatabaseTables(connection.sqlite);
      service = new FinanceService(connection.db);
    });

    it("should set and update savings modes and reflect in telemetry", async () => {
      const userId = "user_savings_test";
      await service.setIncome({
        userId,
        monthlyIncomeCents: 5000000, // 50 000 UAH
        paydayDayOfMonth: 30,
        paydayScheduleType: "monthly",
      });

      // Default should be normal
      let telemetry = await service.getFinancialTelemetry(userId);
      expect(telemetry?.savingsMode).toBe("normal");
      expect(telemetry?.savingsBufferCents).toBe(0);

      // Switch to moderate (-15%)
      await service.setSavingsMode(userId, "moderate");
      telemetry = await service.getFinancialTelemetry(userId);
      expect(telemetry?.savingsMode).toBe("moderate");
      expect(telemetry?.savingsBufferCents).toBeGreaterThan(0);

      // Switch to custom (e.g. 600 UAH/day)
      await service.setSavingsMode(userId, "custom", 60000);
      telemetry = await service.getFinancialTelemetry(userId);
      expect(telemetry?.savingsMode).toBe("custom");
      expect(telemetry?.customDailyLimit).toBe(60000);
      expect(telemetry?.dailySafeToSpend).toBe(60000);
      expect(telemetry?.weeklyLimit).toBe(420000); // 600 * 7 = 4200 UAH
    });
  });
});
