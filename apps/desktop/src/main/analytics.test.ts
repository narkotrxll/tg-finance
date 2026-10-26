import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transactions } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildAnalytics, buildCategoryReport, getCategoryLimits, setCategoryLimit } from "./analytics";
import { BudgetStore } from "./budget-store";
import { addOperation } from "./operations";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("analytics", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-analytics-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function spend(title: string, amount: number, category: string, at: Date): Promise<void> {
    await store.db.insert(transactions).values({
      userId: DESKTOP_HOUSEHOLD,
      memberId: DESKTOP_HOUSEHOLD,
      amount,
      itemName: title,
      category,
      status: "approved_spent",
      kind: "expense",
      direction: "out",
      createdAt: at,
    });
  }

  it("is empty until there is a budget", async () => {
    expect(await buildAnalytics(store.finance, "current", "uk")).toBeNull();
  });

  it("sums the period by category, day and merchant", async () => {
    await createBudget(
      store,
      { monthlyIncomeCents: 40_000_00, payday: { type: "monthly", day: 1 }, currency: "UAH" },
      "en"
    );
    await addOperation(store.finance, { amountCents: 300_00, title: "Silpo", category: "groceries" }, "en");
    await addOperation(store.finance, { amountCents: 200_00, title: "silpo", category: "groceries" }, "en");
    await addOperation(store.finance, { amountCents: 100_00, title: "Coffee", category: "fun_food" }, "en");

    const report = await buildAnalytics(store.finance, "current", "en");
    expect(report!.total).toBe(600_00);
    expect(report!.categories[0]).toMatchObject({ category: "groceries", amount: 500_00, share: 83, count: 2 });
    expect(report!.categories[0]!.title).not.toBe("groceries");
    expect(report!.topMerchants[0]).toMatchObject({ amount: 500_00, count: 2 });
    expect(report!.daily.reduce((sum, d) => sum + d.amount, 0)).toBe(600_00);
    expect(report!.dailyLimit).not.toBeNull();
    expect(report!.members).toEqual([{ id: DESKTOP_HOUSEHOLD, name: null, owner: true, amount: 600_00 }]);
  });

  it("compares a running period with the same days of the one before", async () => {
    await createBudget(
      store,
      { monthlyIncomeCents: 40_000_00, payday: { type: "monthly", day: 1 }, currency: "UAH" },
      "en"
    );
    // Half of October has passed: it is compared with the first half of September
    const now = new Date(2026, 9, 15, 12);
    await spend("Market", 400_00, "groceries", new Date(2026, 9, 5, 12));
    await spend("Market", 450_00, "groceries", new Date(2026, 8, 5, 12));
    await spend("Market", 900_00, "groceries", new Date(2026, 8, 25, 12));

    const current = await buildAnalytics(store.finance, "current", "en", now);
    expect(current!.total).toBe(400_00);
    expect(current!.previousTotal).toBe(450_00);
    expect(current!.categories[0]!.previous).toBe(450_00);

    // A finished period is compared with the whole period before it
    const previous = await buildAnalytics(store.finance, "previous", "en", now);
    expect(previous!.total).toBe(1_350_00);
    expect(previous!.previousTotal).toBe(0);
    expect(previous!.dailyLimit).toBeNull();
    expect(new Date(previous!.to).getTime()).toBeLessThan(new Date(current!.from).getTime());
  });

  it("shows any two days and one category up close, with its limit", async () => {
    await createBudget(
      store,
      { monthlyIncomeCents: 40_000_00, payday: { type: "monthly", day: 1 }, currency: "UAH" },
      "en"
    );
    const now = new Date(2026, 9, 15, 12);
    await spend("Market", 400_00, "groceries", new Date(2026, 9, 5, 12));
    await spend("Market", 300_00, "groceries", new Date(2026, 6, 10, 12));

    const july = await buildAnalytics(store.finance, { from: "2026-07-01", to: "2026-07-31" }, "en", now);
    expect(july).toMatchObject({ period: "custom", total: 300_00, step: "day" });
    await expect(buildAnalytics(store.finance, { from: "2027-01-01", to: "2027-01-02" }, "en", now)).rejects.toThrow();

    await setCategoryLimit(store.finance, "groceries", 1_000_00);
    await expect(setCategoryLimit(store.finance, "bills", 1_000_00)).rejects.toMatchObject({ code: "invalidInput" });
    const limits = await getCategoryLimits(store.finance, "en", now);
    expect(limits.find((l) => l.category === "groceries")).toMatchObject({ spent: 400_00, limit: 1_000_00 });
    expect(limits.find((l) => l.category === "pets")).toMatchObject({ spent: 0, limit: null });

    const groceries = await buildCategoryReport(store.finance, "groceries", "current", "en", now);
    expect(groceries).toMatchObject({ amount: 400_00, limit: 1_000_00, limitable: true });
    expect(groceries!.title).not.toBe("groceries");
    expect(groceries!.operations).toHaveLength(1);
  });
});
