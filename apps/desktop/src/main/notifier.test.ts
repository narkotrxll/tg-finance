import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transactions } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetStore } from "./budget-store";
import { lastOperationId, newOperationNotices } from "./notifier";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

const ALL = { notifySpending: true, notifyIncome: true };

describe("notifications about new card operations", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-notify-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, { monthlyIncomeCents: 40_000_00, payday: { type: "last_day" }, currency: "UAH" }, "ru");
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  /** An operation the way the Monobank sync stores it. */
  async function fromCard(name: string, amount: number, options: { kind?: string; minutesAgo?: number } = {}) {
    const kind = options.kind ?? "expense";
    await store.db.insert(transactions).values({
      userId: DESKTOP_HOUSEHOLD,
      memberId: DESKTOP_HOUSEHOLD,
      amount,
      itemName: name,
      counterName: name,
      category: kind === "expense" ? "groceries" : "general",
      status: "approved_spent",
      kind: kind as "expense",
      direction: kind === "expense" ? "out" : "in",
      source: "monobank",
      cardLabel: "Чёрная ••4242",
      createdAt: new Date(Date.now() - (options.minutesAgo ?? 1) * 60_000),
    });
  }

  it("announces a fresh payment and money coming in, then nothing twice", async () => {
    const start = await lastOperationId(store.db);
    await fromCard("Сільпо", 450_00);
    await fromCard("Зарплата", 30_000_00, { kind: "income" });

    const first = await newOperationNotices(store.finance, store.db, start, ALL, "ru");
    expect(first.notices).toHaveLength(2);
    expect(first.notices[0]!.title).toMatch(/^−450\s₴ · Сільпо$/);
    expect(first.notices[0]!.body).toMatch(/Продукты.*Можно потратить сегодня ещё/);
    expect(first.notices[1]!.title).toMatch(/^\+30\s000\s₴ · Зарплата$/);
    expect(first.notices[1]!.body).toBe("Поступление · Чёрная ••4242");

    expect((await newOperationNotices(store.finance, store.db, first.lastId, ALL, "ru")).notices).toEqual([]);
  });

  it("stays quiet about history, about what is switched off, and sums up a burst", async () => {
    const start = await lastOperationId(store.db);
    await fromCard("Old", 100_00, { minutesAgo: 3 * 24 * 60 });
    await fromCard("Salary", 30_000_00, { kind: "income" });
    expect(
      (await newOperationNotices(store.finance, store.db, start, { notifySpending: true, notifyIncome: false }, "en"))
        .notices
    ).toEqual([]);

    const before = await lastOperationId(store.db);
    for (const name of ["A", "B", "C", "D", "E"]) await fromCard(name, 10_00);
    const burst = await newOperationNotices(store.finance, store.db, before, ALL, "en");
    expect(burst.notices).toEqual([{ title: "5 new card operations", body: "See them in Operations." }]);
  });

  it("warns on its own line when a category is close to its limit", async () => {
    await store.finance.setCategoryLimit(DESKTOP_HOUSEHOLD, "groceries", 1_000_00);
    const start = await lastOperationId(store.db);
    await fromCard("Сільпо", 900_00);
    const [notice] = (await newOperationNotices(store.finance, store.db, start, ALL, "ru")).notices;
    expect(notice!.body.split("\n")[1]).toMatch(/^«Продукты.*»: 900\s₴ из 1000\s₴$/);
  });
});
