import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monobankAccounts } from "@bublik/core/db/schema.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetStore } from "./budget-store";
import { addBill, addGoal, deleteBill, deleteGoal, getPlans, markBillPaid, updateBill, updateGoal } from "./plans";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("plans", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-plans-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  const setUp = () =>
    createBudget(store, { monthlyIncomeCents: 40_000_00, payday: { type: "last_day" }, currency: "UAH" }, "uk");

  it("is empty until there is a budget, and refuses changes", async () => {
    expect(await getPlans(store.finance)).toBeNull();
    await expect(
      addBill(store.finance, { name: "Оренда", amountCents: 1_000_00, category: "housing", dueDay: 1 })
    ).rejects.toMatchObject({ code: "noBudget" });
  });

  it("adds a bill, marks it paid for the month, switches it to variable and deletes it", async () => {
    await setUp();
    await addBill(store.finance, { name: "Інтернет", amountCents: 300_00, category: "utilities", dueDay: 10 });
    let [bill] = (await getPlans(store.finance))!.bills;
    expect(bill).toMatchObject({ name: "Інтернет", amount: 300_00, dueDay: 10, paidThisMonth: false, variable: false });

    await markBillPaid(store.finance, bill!.id);
    [bill] = (await getPlans(store.finance))!.bills;
    expect(bill!.paidThisMonth).toBe(true);
    // Paid: the next date is next month's
    expect(new Date(bill!.nextDate).getMonth()).toBe((new Date().getMonth() + 1) % 12);

    await updateBill(store.finance, { id: bill!.id, variable: true, dueDay: 20 });
    [bill] = (await getPlans(store.finance))!.bills;
    expect(bill).toMatchObject({ variable: true, dueDay: 20 });

    await deleteBill(store.finance, bill!.id);
    expect((await getPlans(store.finance))!.bills).toEqual([]);
    await expect(deleteBill(store.finance, bill!.id)).rejects.toMatchObject({ code: "notFound" });
    await expect(updateBill(store.finance, { id: bill!.id, dueDay: 5 })).rejects.toMatchObject({ code: "notFound" });
  });

  it("keeps goals, deposits into them and lets a jar drive the progress", async () => {
    await setUp();
    await addGoal(store.finance, { name: "Відпустка", targetCents: 20_000_00 });
    let [goal] = (await getPlans(store.finance))!.goals;
    await updateGoal(store.finance, { id: goal!.id, depositCents: 1_500_00 });
    [goal] = (await getPlans(store.finance))!.goals;
    expect(goal).toMatchObject({ name: "Відпустка", target: 20_000_00, current: 1_500_00, jar: null });

    const [jar] = await store.db
      .insert(monobankAccounts)
      .values({
        userId: DESKTOP_HOUSEHOLD,
        token: "t",
        accountName: "На машину",
        accountId: "jar-1",
        isJar: true,
        balance: 7_000_00,
      })
      .returning();
    await updateGoal(store.finance, { id: goal!.id, jarId: jar!.id });
    let plans = (await getPlans(store.finance))!;
    expect(plans.jars).toEqual([{ id: jar!.id, name: "На машину", balance: 7_000_00, currency: "UAH" }]);
    expect(plans.goals[0]).toMatchObject({ jar: "На машину", jarId: jar!.id, current: 7_000_00 });
    await expect(updateGoal(store.finance, { id: goal!.id, depositCents: 100_00 })).rejects.toMatchObject({
      code: "goalFollowsJar",
    });

    // A goal created on a jar that is not there is not kept
    await expect(addGoal(store.finance, { name: "X", targetCents: 100_00, jarId: 999 })).rejects.toMatchObject({
      code: "notFound",
    });
    plans = (await getPlans(store.finance))!;
    expect(plans.goals).toHaveLength(1);

    await deleteGoal(store.finance, goal!.id);
    expect((await getPlans(store.finance))!.goals).toEqual([]);
  });
});
