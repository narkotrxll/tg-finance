import { describe, expect, it } from "vitest";
import { FinanceService } from "@bublik/core/engine/service.js";
import { BudgetSummarySchema } from "@shared/domain";
import { buildBudgetSummary } from "./budget";
import { openDatabase } from "./database";
import { seedDemo } from "./demo";

const NOW = new Date(2026, 9, 17, 18, 0);

function setup() {
  const { db, sqlite } = openDatabase(":memory:");
  return { db, sqlite, finance: new FinanceService(db) };
}

describe("budget summary", () => {
  it("is empty until a budget exists", async () => {
    const { finance, sqlite } = setup();
    expect(await buildBudgetSummary(finance, "uk", NOW)).toBeNull();
    sqlite.close();
  });

  it("summarises the demo household in the contract's shape", async () => {
    const { db, finance, sqlite } = setup();
    await seedDemo(db, finance, "uk", NOW);
    const summary = await buildBudgetSummary(finance, "uk", NOW);
    expect(() => BudgetSummarySchema.parse(summary)).not.toThrow();
    // The demo cards: own money is what they hold less the credit limit; the dollar account is not counted.
    expect(summary!.mode).toBe("balance");
    expect(summary!.bank).toMatchObject({
      onCards: 24_950_00,
      onCardsTotal: 64_950_00,
      creditLimit: 40_000_00,
    });
    expect(summary!.today.spent).toBe(75_00 + 245_00);
    expect(summary!.today.limit).toBeGreaterThan(0);
    expect(summary!.payday.days).toBeGreaterThan(0);
    expect(summary!.recent).toHaveLength(6);
    expect(summary!.saved).toBe(1_899_00);
    expect(summary!.recent.map((op) => op.title)).not.toContain("Навушники");
    expect(summary!.recent[0]).toMatchObject({ title: "Обід біля роботи", category: "fun_food", direction: "out" });
    sqlite.close();
  });

  it("names categories in the requested language", async () => {
    const { db, finance, sqlite } = setup();
    await seedDemo(db, finance, "en", NOW);
    const uk = await buildBudgetSummary(finance, "uk", NOW);
    const en = await buildBudgetSummary(finance, "en", NOW);
    expect(uk!.recent[0]!.categoryTitle).not.toBe(en!.recent[0]!.categoryTitle);
    sqlite.close();
  });
});
