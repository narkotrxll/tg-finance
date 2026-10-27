import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transactions } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getBudgetSettings, saveBudgetSettings } from "./budget-settings";
import { BudgetStore } from "./budget-store";
import { updateOperation } from "./operations";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("budget settings", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-budget-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(
      store,
      { monthlyIncomeCents: 40_000_00, payday: { type: "monthly", day: 5 }, currency: "UAH" },
      "uk"
    );
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("reads what the wizard set, and saves every schedule and mode the bot knows", async () => {
    const before = await getBudgetSettings(store.finance);
    expect(before).toMatchObject({
      monthlyIncomeCents: 40_000_00,
      payday: { type: "monthly", day: 5 },
      savingsMode: "normal",
      mode: "income",
      salaries: [],
    });

    const base = { monthlyIncomeCents: 52_000_00, monthlySavingsCents: 3_000_00, timezone: "Europe/Warsaw" };
    await saveBudgetSettings(store.finance, {
      ...base,
      payday: { type: "twice_monthly", first: 10, second: 0 },
      savingsMode: "custom",
      customDailyLimitCents: 900_00,
    });
    expect(await getBudgetSettings(store.finance)).toMatchObject({
      ...base,
      payday: { type: "twice_monthly", first: 10, second: 0 },
      savingsMode: "custom",
      customDailyLimitCents: 900_00,
    });

    await saveBudgetSettings(store.finance, {
      ...base,
      payday: { type: "biweekly", anchor: "2026-10-02" },
      savingsMode: "moderate",
      customDailyLimitCents: 900_00,
    });
    const after = await getBudgetSettings(store.finance);
    expect(after.payday).toEqual({ type: "biweekly", anchor: "2026-10-02" });
    // The daily amount belongs to the custom mode only.
    expect(after.customDailyLimitCents).toBeNull();
  });

  it("refuses an unknown time zone and a custom mode without an amount", async () => {
    const input = {
      monthlyIncomeCents: 1,
      monthlySavingsCents: 0,
      payday: { type: "last_day" as const },
      savingsMode: "normal" as const,
      customDailyLimitCents: null,
    };
    await expect(saveBudgetSettings(store.finance, { ...input, timezone: "Mars/Olympus" })).rejects.toMatchObject({
      code: "invalidInput",
    });
    await expect(
      saveBudgetSettings(store.finance, { ...input, timezone: "Europe/Kyiv", savingsMode: "custom" })
    ).rejects.toThrow();
  });

  it("learns a salary marked on an incoming card payment", async () => {
    const [row] = await store.db
      .insert(transactions)
      .values({
        userId: DESKTOP_HOUSEHOLD,
        memberId: DESKTOP_HOUSEHOLD,
        amount: 35_000_00,
        itemName: "ТОВ Ромашка",
        counterName: "ТОВ Ромашка",
        category: "income",
        status: "approved_spent",
        kind: "income",
        direction: "in",
        source: "monobank",
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      })
      .returning();
    const marked = await updateOperation(store.finance, { id: row!.id, isSalary: true }, "uk");
    expect(marked.operation.isSalary).toBe(true);
    const { salaries } = await getBudgetSettings(store.finance);
    expect(salaries).toEqual([expect.objectContaining({ label: "ТОВ Ромашка", expected: 35_000_00 })]);

    await updateOperation(store.finance, { id: row!.id, isSalary: false }, "uk");
    expect((await getBudgetSettings(store.finance)).salaries).toEqual([]);
  });
});
