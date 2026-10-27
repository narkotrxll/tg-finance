import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monobankAccounts, transactions } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetStore } from "./budget-store";
import { addCredits, debtPlan, findCredits, setDebtBalance } from "./debts";
import { addBill } from "./plans";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("debts", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-debts-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  const setUp = () =>
    createBudget(store, { monthlyIncomeCents: 40_000_00, payday: { type: "last_day" }, currency: "UAH" }, "uk");
  const debt = (name: string, monthly: number, balance: number | null) =>
    store.finance.addFixedObligation({
      userId: DESKTOP_HOUSEHOLD,
      name,
      amountCents: monthly,
      category: "debt",
      dueDayOfMonth: 15,
      totalBalanceCents: balance,
    });

  it("has no plan without a budget or without debts", async () => {
    expect(await debtPlan(store.finance, "snowball")).toBeNull();
    await setUp();
    await addBill(store.finance, { name: "Оренда", amountCents: 14_000_00, category: "housing", dueDay: 1 });
    expect(await debtPlan(store.finance, "snowball")).toBeNull();
  });

  it("orders debts smallest or largest first and counts the months left", async () => {
    await setUp();
    await debt("Холодильник", 2_000_00, 20_000_00);
    await debt("Телефон", 1_000_00, 2_500_00);
    const now = new Date(2026, 9, 27);

    const snowball = (await debtPlan(store.finance, "snowball", now))!;
    expect(snowball.debts.map((d) => d.name)).toEqual(["Телефон", "Холодильник"]);
    expect(snowball.debts[0]).toMatchObject({ balance: 2_500_00, monthsLeft: 3, creditLimit: false });
    // Three payments: October, November, December.
    expect(new Date(snowball.debts[0]!.paidOffBy!).getMonth()).toBe(11);
    expect(snowball).toMatchObject({ totalMonthly: 3_000_00, totalBalance: 22_500_00, freeDaily: 100_00 });
    expect(snowball.steps.map((s) => s.dailyBoost)).toEqual([33_33, 100_00]);

    const avalanche = (await debtPlan(store.finance, "avalanche", now))!;
    expect(avalanche.debts.map((d) => d.name)).toEqual(["Холодильник", "Телефон"]);
  });

  it("sets what is left on a debt, and only on a debt", async () => {
    await setUp();
    const loan = await debt("Кредит", 1_500_00, null);
    expect((await debtPlan(store.finance, "snowball"))!.debts[0]).toMatchObject({ balance: null, monthsLeft: null });

    await setDebtBalance(store.finance, loan.id, 9_000_00);
    expect((await debtPlan(store.finance, "snowball"))!.debts[0]).toMatchObject({ balance: 9_000_00, monthsLeft: 6 });

    await addBill(store.finance, { name: "Оренда", amountCents: 14_000_00, category: "housing", dueDay: 1 });
    const rent = (await store.finance.getFixedObligations(DESKTOP_HOUSEHOLD)).find((o) => o.name === "Оренда")!;
    await expect(setDebtBalance(store.finance, rent.id, 1_00)).rejects.toMatchObject({ code: "notFound" });
  });

  it("finds an instalment in the card payments and adds it once", async () => {
    await setUp();
    await store.db.insert(monobankAccounts).values({
      userId: DESKTOP_HOUSEHOLD,
      token: "t",
      accountName: "Чорна",
      accountId: "acc-1",
      currencyCode: 980,
      balance: 10_000_00,
    });
    await store.db.insert(transactions).values({
      userId: DESKTOP_HOUSEHOLD,
      memberId: DESKTOP_HOUSEHOLD,
      amount: 2_499_00,
      itemName: "Оплата частинами",
      category: "general",
      status: "approved_spent",
      kind: "expense",
      direction: "out",
      source: "monobank",
      cardLabel: "Чорна ••4242",
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    });

    const [found] = await findCredits(store.finance);
    expect(found).toMatchObject({ monthly: 2_499_00, added: false });
    expect(await addCredits(store.finance, [found!.id])).toBe(1);
    expect((await debtPlan(store.finance, "snowball"))!.debts[0]!.monthly).toBe(2_499_00);

    const [again] = await findCredits(store.finance);
    expect(again!.added).toBe(true);
    expect(await addCredits(store.finance, [again!.id])).toBe(0);
  });
});
