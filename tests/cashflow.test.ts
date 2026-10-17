import { describe, it, expect } from "vitest";
import {
  computeBalanceBudget,
  deriveIncomeStreams,
  nextExpectedDate,
  type CashflowObligation,
  type IncomeStream,
} from "@bublik/core/engine/cashflow.js";
import { startOfLocalDay, startOfLocalWeek } from "@bublik/core/engine/time.js";

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);

const hisSalary: IncomeStream = {
  key: "his",
  label: "salary (Max)",
  typicalDay: 25,
  expectedAmount: 5_000_000,
  lastReceived: d(2026, 9, 25),
};
const rent = (paid: string[] = []): CashflowObligation => ({
  id: 1,
  name: "Rent",
  amount: 1_000_000,
  dueDayOfMonth: 5,
  paidPeriods: new Set(paid),
});
const fallback = { date: d(2026, 10, 31), label: "payday", amount: 0 };

describe("Income streams", () => {
  it("splits an advance and a salary from one employer into two streams", () => {
    const streams = deriveIncomeStreams([
      { streamKey: "acme", label: "ACME", amount: 1_000_000, date: d(2026, 8, 15) },
      { streamKey: "acme", label: "ACME", amount: 2_000_000, date: d(2026, 8, 30) },
      { streamKey: "acme", label: "ACME", amount: 1_100_000, date: d(2026, 9, 15) },
      { streamKey: "acme", label: "ACME", amount: 2_100_000, date: d(2026, 9, 30) },
    ]);
    expect(streams).toHaveLength(2);
    const advance = streams.find((s) => s.typicalDay === 15)!;
    const salary = streams.find((s) => s.typicalDay === 30)!;
    expect(advance.expectedAmount).toBe(1_000_000); // the smaller one: conservative
    expect(salary.lastReceived).toEqual(d(2026, 9, 30));
  });

  it("keeps a salary paid early before a weekend in its usual stream", () => {
    const [stream] = deriveIncomeStreams([
      { streamKey: "acme", label: "ACME", amount: 2_000_000, date: d(2026, 8, 1) },
      { streamKey: "acme", label: "ACME", amount: 2_000_000, date: d(2026, 9, 1) },
      { streamKey: "acme", label: "ACME", amount: 2_000_000, date: d(2026, 9, 28) },
    ]);
    expect(stream.typicalDay).toBe(1);
    // The September 28 payment was October's salary: the next one is in November
    expect(nextExpectedDate(stream, d(2026, 10, 3))).toEqual(d(2026, 11, 1));
  });

  it("still expects a salary that is a couple of days late, but not a badly late one", () => {
    const stream: IncomeStream = { ...hisSalary, typicalDay: 1, lastReceived: d(2026, 9, 1) };
    expect(nextExpectedDate(stream, d(2026, 10, 3))).toEqual(d(2026, 10, 4));
    expect(nextExpectedDate(stream, d(2026, 10, 7))).toEqual(d(2026, 11, 1));
  });
});

describe("Balance-based daily limit", () => {
  it("divides the money left after unpaid bills by the days until the salary", () => {
    const budget = computeBalanceBudget({
      today: d(2026, 10, 3),
      availableNow: 3_000_000,
      spentToday: 0,
      incomeStreams: [hisSalary],
      fallbackPayday: fallback,
      obligations: [rent()],
      savingsReserve: 0,
    });
    expect(budget.bindingDate).toEqual(d(2026, 10, 25));
    expect(budget.daysRemaining).toBe(22);
    expect(budget.reservedObligations).toBe(1_000_000);
    expect(budget.freeUntilBinding).toBe(2_000_000);
    expect(budget.dailyLimit).toBe(Math.floor(2_000_000 / 22));
  });

  it("does not reserve a bill that was already paid this month", () => {
    const budget = computeBalanceBudget({
      today: d(2026, 10, 3),
      availableNow: 3_000_000,
      spentToday: 0,
      incomeStreams: [hisSalary],
      fallbackPayday: fallback,
      obligations: [rent(["2026-10"])],
      savingsReserve: 0,
    });
    expect(budget.reservedObligations).toBe(0);
    expect(budget.dailyLimit).toBe(Math.floor(3_000_000 / 22));
  });

  it("does not let a small early salary unlock money meant to last until the big one", () => {
    const herSalary: IncomeStream = {
      key: "her",
      label: "salary (Anna)",
      typicalDay: 5,
      expectedAmount: 1_000_000,
      lastReceived: d(2026, 9, 5),
    };
    const budget = computeBalanceBudget({
      today: d(2026, 10, 3),
      availableNow: 1_000_000,
      spentToday: 0,
      incomeStreams: [hisSalary, herSalary],
      fallbackPayday: fallback,
      obligations: [],
      savingsReserve: 0,
    });
    // Until Oct 5 alone it would be 5 000 UAH/day; the money must last until Oct 25
    expect(budget.bindingLabel).toBe("salary (Max)");
    expect(budget.dailyLimit).toBe(Math.floor(2_000_000 / 22));
  });

  it("keeps today's limit stable while the money is being spent", () => {
    const base = {
      today: d(2026, 10, 3),
      incomeStreams: [hisSalary],
      fallbackPayday: fallback,
      obligations: [],
      savingsReserve: 0,
    };
    const morning = computeBalanceBudget({ ...base, availableNow: 2_200_000, spentToday: 0 });
    const evening = computeBalanceBudget({ ...base, availableNow: 2_150_000, spentToday: 50_000 });
    expect(evening.dailyLimit).toBe(morning.dailyLimit);
  });

  it("sets planned savings aside and applies the savings mode", () => {
    const budget = computeBalanceBudget({
      today: d(2026, 10, 3),
      availableNow: 2_200_000,
      spentToday: 0,
      incomeStreams: [hisSalary],
      fallbackPayday: fallback,
      obligations: [],
      savingsReserve: 200_000,
      savingsMode: "moderate",
    });
    expect(budget.freeUntilBinding).toBe(2_000_000);
    expect(budget.savingsBufferCents).toBe(300_000); // 15% kept aside
    expect(budget.dailyLimit).toBe(Math.floor(1_700_000 / 22));
  });

  it("uses the profile payday until a salary is recognized, and never goes negative", () => {
    const budget = computeBalanceBudget({
      today: d(2026, 10, 3),
      availableNow: -500_000, // credit card in use
      spentToday: 0,
      incomeStreams: [],
      fallbackPayday: fallback,
      obligations: [],
      savingsReserve: 0,
    });
    expect(budget.bindingDate).toEqual(d(2026, 10, 31));
    expect(budget.dailyLimit).toBe(0);
  });
});

describe("Local day boundaries", () => {
  it("finds midnight in Kyiv regardless of the server time zone", () => {
    // 2026-10-03 01:30 in Kyiv (UTC+3) is still 2026-10-02 22:30 UTC
    const instant = new Date(Date.UTC(2026, 9, 2, 22, 30));
    expect(startOfLocalDay(instant, "Europe/Kyiv").toISOString()).toBe("2026-10-02T21:00:00.000Z");
    // Saturday Oct 3 → Monday Sep 28
    expect(startOfLocalWeek(instant, "Europe/Kyiv").toISOString()).toBe("2026-09-27T21:00:00.000Z");
  });
});
