import { describe, it, expect } from "vitest";
import { generateDeterministicVerdict } from "../src/llm/auditor.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { FinancialTelemetry } from "@bublik/core/engine/types.js";

describe("Financial Mentor: Zero-Hallucination & Empathetic Verdict Generation", () => {
  const dummyTelemetry: FinancialTelemetry = {
    currency: "UAH",
    timezone: "Europe/Kyiv",
    monthlyIncome: 4500000,
    extraIncomesInPeriod: 0,
    mandatorySavings: 0,
    totalFixedObligations: 1500000,
    freeDisposableIncome: 3000000,
    totalSpentInPeriod: 0,
    remainingFreeDisposable: 3000000,
    daysUntilPayday: 10,
    nextPayday: new Date(2026, 8, 20),
    dailySafeToSpend: 300000,
    todaySpent: 0,
    remainingToday: 300000,
    totalSavedCapital: 0,
    totalDebtMinimums: 200000,
    streakCount: 5,
    paydayScheduleType: "monthly",
    language: "ru",
  };

  it("should generate empathetic safe verdict with streak when within budget (Flow 1)", () => {
    const evaluation = FinanceEngine.evaluatePurchase({
      purchaseAmount: 8000, // 80 UAH
      todayAllowance: 300000, // 3 000 UAH
      todaySpent: 0,
      remainingFreeDisposable: 3000000,
      daysRemaining: 10,
      minimumDebtPayment: 200000,
    });

    const verdict = generateDeterministicVerdict({
      item: "кофе",
      evaluation,
      telemetry: dummyTelemetry,
      activeGoals: [{ name: "Ноутбук", targetCents: 4500000, currentCents: 1500000 }],
    });

    expect(verdict).toContain("ОСОЗНАННАЯ ПОКУПКА");
    expect(verdict).toContain("кофе");
    expect(verdict).toContain("80 UAH");
    expect(verdict).toContain("3 000 UAH");
    expect(verdict).toContain("2 920 UAH");
    expect(verdict).toContain("5 дн."); // streak
    expect(verdict).toContain("Ноутбук"); // active goal
  });

  it("should generate wise impulse trade-off verdict referencing debts and goals (Flow 2)", () => {
    const evaluation = FinanceEngine.evaluatePurchase({
      purchaseAmount: 600000, // 6 000 UAH
      todayAllowance: 300000, // 3 000 UAH
      todaySpent: 100000, // 1 000 UAH spent
      remainingFreeDisposable: 3000000,
      daysRemaining: 10,
      minimumDebtPayment: 200000, // 2 000 UAH debt
    });

    const verdict = generateDeterministicVerdict({
      item: "AirPods Max",
      evaluation,
      telemetry: dummyTelemetry,
      activeDebts: [{ name: "Кредитка Монобанк", amountCents: 200000 }],
      activeGoals: [{ name: "Ноутбук", targetCents: 4500000, currentCents: 1500000 }],
    });

    expect(verdict).toContain("ПРЕВЫШЕНИЕ ЛИМИТА");
    expect(verdict).toContain("AirPods Max");
    expect(verdict).toContain("6 000 UAH");
    expect(verdict).toContain("2 000 UAH");
    expect(verdict).toContain("4 000 UAH");
    expect(verdict).toContain("10 дн.");
    expect(verdict).toContain("Кредитка Монобанк");
    expect(verdict).toContain("300%");
    expect(verdict).toContain("Ноутбук");
    expect(verdict).toContain("паузу на 15 мин");
  });

  it("should format simulation header in What-If mode", () => {
    const evaluation = FinanceEngine.evaluatePurchase({
      purchaseAmount: 100000,
      todayAllowance: 300000,
      todaySpent: 0,
      remainingFreeDisposable: 3000000,
      daysRemaining: 10,
      minimumDebtPayment: 200000,
    });

    const verdict = generateDeterministicVerdict({
      item: "пицца",
      evaluation,
      telemetry: dummyTelemetry,
      isWhatIfSimulation: true,
    });

    expect(verdict).toContain("СИМУЛЯЦИЯ: СОВЕТ НАСТАВНИКА");
  });
});
