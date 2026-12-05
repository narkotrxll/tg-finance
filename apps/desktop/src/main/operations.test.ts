import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transactions } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetStore } from "./budget-store";
import { addOperation, deleteOperation, listOperations, updateOperation } from "./operations";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("operations", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-ops-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, { monthlyIncomeCents: 40_000_00, payday: { type: "last_day" }, currency: "UAH" }, "uk");
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  /** A card payment the way the Monobank sync stores it. */
  async function cardPayment(title: string, amount: number, minutesAgo = 5): Promise<number> {
    const [row] = await store.db
      .insert(transactions)
      .values({
        userId: DESKTOP_HOUSEHOLD,
        memberId: DESKTOP_HOUSEHOLD,
        amount,
        itemName: title,
        category: "general",
        status: "approved_spent",
        isImpulseOverride: false,
        source: "monobank",
        externalId: `mono-${title}-${amount}`,
        counterName: title,
        kind: "expense",
        direction: "out",
        createdAt: new Date(Date.now() - minutesAgo * 60_000),
      })
      .returning();
    return row!.id;
  }

  it("adds a cash purchase and lists it with the category in the UI language", async () => {
    const result = await addOperation(
      store.finance,
      { amountCents: 120_00, title: "Кава", category: "fun_food" },
      "uk"
    );
    expect(result.status).toBe("added");

    const page = await listOperations(store.finance, {}, "uk");
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ title: "Кава", amount: 120_00, spending: 120_00, fromBank: false });
    expect(page.items[0]?.categoryTitle).not.toBe("fun_food");
    expect(page.categories.map((c) => c.key)).toContain("groceries");
    expect(page.hasMore).toBe(false);
  });

  it("asks before recording what looks like a card payment again", async () => {
    await cardPayment("Сільпо", 842_50);
    const input = { amountCents: 842_50, title: "Сільпо", category: "groceries" };
    const first = await addOperation(store.finance, input, "uk");
    expect(first.status).toBe("duplicate");
    expect((await listOperations(store.finance, {}, "uk")).items).toHaveLength(1);

    const forced = await addOperation(store.finance, { ...input, force: true }, "uk");
    expect(forced.status).toBe("added");
  });

  it("pages, filters and searches", async () => {
    for (let i = 0; i < 5; i++) {
      await addOperation(store.finance, { amountCents: 100 + i, title: `Покупка ${i}`, category: "general" }, "en");
    }
    const first = await listOperations(store.finance, { limit: 3 }, "en");
    expect(first.items).toHaveLength(3);
    expect(first.hasMore).toBe(true);
    const rest = await listOperations(store.finance, { limit: 3, offset: 3 }, "en");
    expect(rest.items).toHaveLength(2);
    expect(rest.hasMore).toBe(false);

    expect((await listOperations(store.finance, { query: "покупка 4" }, "en")).items).toHaveLength(1);
    expect((await listOperations(store.finance, { filter: "income" }, "en")).items).toHaveLength(0);
  });

  it("re-categorizes a bank operation for the whole merchant, a typed one alone", async () => {
    const a = await cardPayment("Uklon", 189_00, 30);
    await cardPayment("Uklon", 210_00, 10);
    const result = await updateOperation(store.finance, { id: a, category: "transport" }, "en");
    expect(result.affected).toBe(2);
    expect(result.operation.category).toBe("transport");

    const typed = await addOperation(store.finance, { amountCents: 50_00, title: "Taxi", category: "general" }, "en");
    if (typed.status !== "added") throw new Error("not added");
    const own = await updateOperation(store.finance, { id: typed.operation.id, category: "transport" }, "en");
    expect(own.affected).toBe(1);

    await expect(updateOperation(store.finance, { id: a, category: "nope" }, "en")).rejects.toMatchObject({
      code: "invalidInput",
    });
  });

  it("marks a transfer as not spending", async () => {
    const id = await cardPayment("Олена", 1_000_00);
    const { operation } = await updateOperation(store.finance, { id, kind: "transfer" }, "en");
    expect(operation.kind).toBe("transfer");
    expect(operation.spending).toBe(0);
  });

  it("deletes typed and bank operations for good", async () => {
    const bank = await cardPayment("Сільпо", 300_00);
    const typed = await addOperation(store.finance, { amountCents: 75_00, title: "Хліб", category: "groceries" }, "uk");
    if (typed.status !== "added") throw new Error("not added");
    await deleteOperation(store.finance, typed.operation.id);
    expect((await listOperations(store.finance, {}, "uk")).items.map((o) => o.id)).toEqual([bank]);
    await expect(deleteOperation(store.finance, typed.operation.id)).rejects.toMatchObject({ code: "notFound" });

    await deleteOperation(store.finance, bank);
    expect((await listOperations(store.finance, {}, "uk")).items).toEqual([]);
    expect(await store.finance.getTransaction(bank)).toBeNull();
    await expect(deleteOperation(store.finance, 9999)).rejects.toMatchObject({ code: "notFound" });
  });

  it("changes who paid for a card payment", async () => {
    const bank = await cardPayment("Наш Край", 412_40);
    await expect(updateOperation(store.finance, { id: bank, memberId: "local:nobody" }, "uk")).rejects.toMatchObject({
      code: "notFound",
    });
    const partner = await store.finance.household.addLocalMember(DESKTOP_HOUSEHOLD, "Аліна");
    const { operation } = await updateOperation(store.finance, { id: bank, memberId: partner }, "uk");
    expect(operation.member).toEqual({ id: partner, name: "Аліна", owner: false });
  });

  it("links a card payment to a bill, which then counts as paid, and unlinks it", async () => {
    const bill = await store.finance.addFixedObligation({
      userId: DESKTOP_HOUSEHOLD,
      name: "Інтернет",
      amountCents: 300_00,
      category: "utilities",
      dueDayOfMonth: 10,
    });
    const id = await cardPayment("Volia", 300_00);
    expect((await listOperations(store.finance, {}, "uk")).bills).toEqual([{ id: bill.id, name: "Інтернет" }]);

    const linked = await updateOperation(store.finance, { id, billId: bill.id }, "uk");
    expect(linked.operation.billId).toBe(bill.id);
    expect(linked.link).toEqual({ becameVariable: false, alsoLinked: 0 });
    expect(linked.operation.spending).toBe(300_00);

    const unlinked = await updateOperation(store.finance, { id, billId: null }, "uk");
    expect(unlinked.operation.billId).toBeNull();
    expect(unlinked.link).toBeNull();

    const typed = await addOperation(
      store.finance,
      { amountCents: 300_00, title: "Інтернет", category: "general", force: true },
      "uk"
    );
    if (typed.status !== "added") throw new Error("not added");
    await expect(
      updateOperation(store.finance, { id: typed.operation.id, billId: bill.id }, "uk")
    ).rejects.toMatchObject({
      code: "invalidInput",
    });
    await expect(updateOperation(store.finance, { id, billId: 9999 }, "uk")).rejects.toMatchObject({
      code: "notFound",
    });
  });
});
