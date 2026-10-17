import { describe, it, expect } from "vitest";
import { FinanceEngine } from "@bublik/core/engine/finance.js";

describe("FinanceEngine: Deterministic Calculations", () => {
  describe("Calendar & Payday Calculations", () => {
    it("should calculate exact days until payday within the same month", () => {
      // 2026-09-12 to 2026-09-20 = 8 days
      const today = new Date(2026, 8, 12); // Month is 0-indexed (8 = September)
      const payday = 20;

      const result = FinanceEngine.calculateDaysUntilPayday(today, payday);
      expect(result.daysRemaining).toBe(8);
      expect(result.nextPaydayDate.getFullYear()).toBe(2026);
      expect(result.nextPaydayDate.getMonth()).toBe(8);
      expect(result.nextPaydayDate.getDate()).toBe(20);
    });

    it("should calculate exact days when payday crosses a month boundary", () => {
      // 2026-09-25 to 2026-10-05
      // September has 30 days. Sep 25 to Oct 5 = (30 - 25) + 5 = 10 days
      const today = new Date(2026, 8, 25);
      const payday = 5;

      const result = FinanceEngine.calculateDaysUntilPayday(today, payday);
      expect(result.daysRemaining).toBe(10);
      expect(result.nextPaydayDate.getFullYear()).toBe(2026);
      expect(result.nextPaydayDate.getMonth()).toBe(9); // October
      expect(result.nextPaydayDate.getDate()).toBe(5);
    });

    it("should handle year boundary transition (December to January)", () => {
      // 2026-12-28 to 2027-01-05
      // December has 31 days. Dec 28 to Jan 5 = (31 - 28) + 5 = 8 days
      const today = new Date(2026, 11, 28);
      const payday = 5;

      const result = FinanceEngine.calculateDaysUntilPayday(today, payday);
      expect(result.daysRemaining).toBe(8);
      expect(result.nextPaydayDate.getFullYear()).toBe(2027);
      expect(result.nextPaydayDate.getMonth()).toBe(0); // January
      expect(result.nextPaydayDate.getDate()).toBe(5);
    });

    it("should clamp payday when target day does not exist in month (e.g. Feb 31 -> Feb 28)", () => {
      // 2027 is not a leap year -> Feb has 28 days
      const today = new Date(2027, 0, 20); // Jan 20
      const payday = 31; // Target 31st

      // Payday for January is Jan 31
      const janResult = FinanceEngine.calculateDaysUntilPayday(today, payday);
      expect(janResult.nextPaydayDate.getDate()).toBe(31);

      // Now from Jan 31, next is February
      const endOfJan = new Date(2027, 0, 31);
      const febResult = FinanceEngine.calculateDaysUntilPayday(endOfJan, payday);
      expect(febResult.nextPaydayDate.getMonth()).toBe(1); // February
      expect(febResult.nextPaydayDate.getDate()).toBe(28); // Clamped to 28!
    });

    it("should handle leap year correctly (Feb 29)", () => {
      // 2028 IS a leap year -> Feb has 29 days
      const dayInFeb = FinanceEngine.getValidDayOfMonth(2028, 1, 31);
      expect(dayInFeb).toBe(29);

      // 2027 is NOT a leap year -> Feb has 28 days
      const nonLeapDay = FinanceEngine.getValidDayOfMonth(2027, 1, 31);
      expect(nonLeapDay).toBe(28);
    });

    it("should calculate days until end of month when payday is floating / 0 / null", () => {
      // 2026-09-12 (Sep has 30 days) -> Sep 12 to Oct 1 = 19 days
      const today = new Date(2026, 8, 12);
      const result = FinanceEngine.calculateDaysUntilPayday(today, 0);

      expect(result.isFloatingPayday).toBe(true);
      expect(result.daysRemaining).toBe(19);
      expect(result.currentPeriodStartDate.getDate()).toBe(1);
      expect(result.nextPaydayDate.getMonth()).toBe(9); // Oct
      expect(result.nextPaydayDate.getDate()).toBe(1);
    });

    it("should handle end of month day in floating payday mode", () => {
      // 2026-09-30 -> last day of September, daysRemaining = 1
      const today = new Date(2026, 8, 30);
      const result = FinanceEngine.calculateDaysUntilPayday(today, null);

      expect(result.isFloatingPayday).toBe(true);
      expect(result.daysRemaining).toBe(1);
    });
  });

  describe("Free Disposable Income", () => {
    it("should compute exact free disposable with integer cents", () => {
      const income = 5000000; // 50 000 UAH
      const obligations = 1500000; // 15 000 UAH
      const savings = 500000; // 5 000 UAH

      const free = FinanceEngine.calculateFreeDisposable(income, obligations, savings);
      expect(free).toBe(3000000); // 30 000 UAH
    });

    it("should handle negative free disposable when commitments exceed income", () => {
      const income = 2000000;
      const obligations = 2500000;

      const free = FinanceEngine.calculateFreeDisposable(income, obligations, 0);
      expect(free).toBe(-500000);
    });
  });

  describe("Daily Safe To Spend (DSTS)", () => {
    it("should divide remaining disposable by remaining days", () => {
      const freeDisposable = 3000000; // 30 000 UAH (cents)
      const daysRemaining = 10;

      const dsts = FinanceEngine.calculateDailySafeToSpend(freeDisposable, daysRemaining);
      expect(dsts).toBe(300000); // 3 000 UAH per day
    });

    it("should floor cents and avoid floating point inaccuracies", () => {
      const freeDisposable = 100000; // 1 000.00 UAH
      const daysRemaining = 3;

      const dsts = FinanceEngine.calculateDailySafeToSpend(freeDisposable, daysRemaining);
      expect(dsts).toBe(33333); // 333.33 UAH
      expect(Number.isInteger(dsts)).toBe(true);
    });

    it("should return 0 if free disposable is non-positive or days <= 0", () => {
      expect(FinanceEngine.calculateDailySafeToSpend(-500, 10)).toBe(0);
      expect(FinanceEngine.calculateDailySafeToSpend(0, 10)).toBe(0);
      expect(FinanceEngine.calculateDailySafeToSpend(5000, 0)).toBe(0);
    });
  });

  describe("evaluatePurchase: Safe vs Impulse Overdraft", () => {
    it("should evaluate a purchase within today's allowance as SAFE (Flow 1)", () => {
      const result = FinanceEngine.evaluatePurchase({
        purchaseAmount: 15000, // 150 UAH
        todayAllowance: 50000, // 500 UAH
        todaySpent: 10000, // 100 UAH already spent
        remainingFreeDisposable: 500000, // 5 000 UAH
        daysRemaining: 10,
        minimumDebtPayment: 300000, // 3 000 UAH
      });

      expect(result.isSafe).toBe(true);
      if (result.isSafe) {
        expect(result.remainingToday).toBe(40000); // 400 UAH
        expect(result.remainingTodayAfter).toBe(25000); // 250 UAH
        expect(result.purchaseAmount).toBe(15000);
      }
    });

    it("should evaluate a purchase exceeding today's allowance as IMPULSE OVERDRAFT (Flow 2)", () => {
      const result = FinanceEngine.evaluatePurchase({
        purchaseAmount: 200000, // 2 000 UAH
        todayAllowance: 50000, // 500 UAH
        todaySpent: 20000, // 200 UAH spent today
        remainingFreeDisposable: 500000, // 5 000 UAH left for cycle
        daysRemaining: 10,
        minimumDebtPayment: 400000, // 4 000 UAH
      });

      expect(result.isSafe).toBe(false);
      if (!result.isSafe) {
        // Remaining today before purchase was 500 - 200 = 300 UAH (30000 cents)
        expect(result.remainingToday).toBe(30000);
        // Deficit = 2000 - 300 = 1700 UAH (170000 cents)
        expect(result.deficitDelta).toBe(170000);
        // Remaining after purchase: 5000 - 2000 = 3000 UAH
        // Subsequent days: 10 - 1 = 9 days
        // New DSTS: 3000 / 9 = 333.33 UAH (33333 cents)
        expect(result.newDsts).toBe(33333);
        // Daily cut: 50000 - 33333 = 16667 cents (166.67 UAH daily loss)
        expect(result.dailyCut).toBe(16667);
        // Debt ratio: (2000 / 4000) * 100 = 50.0%
        expect(result.debtRatio).toBe(50.0);
      }
    });
  });

  describe("Formatting Utilities", () => {
    it("should format cents properly with thousands separation", () => {
      expect(FinanceEngine.formatCents(150000, "UAH")).toBe("1 500 UAH");
      expect(FinanceEngine.formatCents(123456, "UAH")).toBe("1 234.56 UAH");
      expect(FinanceEngine.formatCents(50, "USD")).toBe("0.50 USD");
      expect(FinanceEngine.formatCents(0, "EUR")).toBe("0 EUR");
    });
  });
});
