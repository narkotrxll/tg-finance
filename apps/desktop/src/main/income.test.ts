import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monobankAccounts } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildBudgetSummary } from "./budget";
import { BudgetStore } from "./budget-store";
import { addOperation, deleteOperation } from "./operations";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("income typed in by hand", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-income-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, { monthlyIncomeCents: 30_000_00, payday: { type: "last_day" }, currency: "UAH" }, "ru");
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  const add = (amountCents: number, title: string, income = false) =>
    addOperation(store.finance, { amountCents, title, category: "general", income }, "ru");
  const summary = async () => (await buildBudgetSummary(store.finance, "ru"))!;

  it("adds to the budget until payday when it is planned from the income", async () => {
    const before = await summary();
    const result = await add(6_000_00, "Подработка", true);
    expect(result).toMatchObject({ status: "added", operation: { title: "Подработка", direction: "in" } });
    const after = await summary();
    expect(after.period.free).toBe(before.period.free + 6_000_00);
    expect(after.today.limit).toBeGreaterThan(before.today.limit);
    expect(after.recent[0]).toMatchObject({ title: "Подработка", direction: "in", spending: 0 });

    if (result.status !== "added") return;
    await deleteOperation(store.finance, result.operation.id);
    expect((await summary()).period.free).toBe(before.period.free);
  });

  it("with cards, pays for typed purchases instead of the card balance", async () => {
    await store.db.insert(monobankAccounts).values({
      userId: DESKTOP_HOUSEHOLD,
      token: "t",
      accountName: "Чёрная",
      accountId: "acc-1",
      currencyCode: 980,
      balance: 20_000_00,
      isTracked: true,
    });
    expect((await summary()).mode).toBe("balance");
    await add(1_000_00, "Наличные от друга", true);

    await add(600_00, "Рынок");
    expect((await summary()).today.spent).toBe(0);
    // Only what the cash did not cover counts.
    await add(600_00, "Рынок");
    expect((await summary()).today.spent).toBe(200_00);
  });
});
