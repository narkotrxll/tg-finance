import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildBudgetSummary } from "./budget";
import { BudgetStore } from "./budget-store";
import { decidePurchase, purchaseReminders, THINK_MS } from "./impulse";
import { addOperation } from "./operations";
import { createBudget } from "./setup";

describe("purchases over today's limit", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-impulse-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, { monthlyIncomeCents: 40_000_00, payday: { type: "last_day" }, currency: "UAH" }, "ru");
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  const purchase = (amountCents: number, impulse?: "buy" | "wait" | "skip") =>
    addOperation(store.finance, { amountCents, title: "Наушники", category: "electronics", impulse }, "ru", true);
  const summary = async () => (await buildBudgetSummary(store.finance, "ru"))!;

  it("records what fits, and asks first about what does not, recording nothing", async () => {
    expect((await purchase(50_00)).status).toBe("added");
    const { today } = await summary();
    const result = await purchase(today.remaining + 1_000_00);
    expect(result).toMatchObject({ status: "overLimit", check: { over: 1_000_00, remainingToday: today.remaining } });
    if (result.status !== "overLimit") return;
    expect(result.check.newDaily).toBeLessThan(today.limit);
    expect((await summary()).recent).toHaveLength(1);
    // Without the setting there is no question.
    const big = await addOperation(
      store.finance,
      { amountCents: 99_000_00, title: "Ноутбук", category: "general" },
      "ru"
    );
    expect(big.status).toBe("added");
  });

  it("keeps what was not bought", async () => {
    expect(await purchase(5_000_00, "skip")).toEqual({ status: "skipped", amount: 5_000_00 });
    const after = await summary();
    expect(after.saved).toBe(5_000_00);
    expect(after.recent).toEqual([]);
  });

  it("waits while it is thought over, reminds once when the time is up, then buys it", async () => {
    const result = await purchase(5_000_00, "wait");
    expect(result.status).toBe("waiting");
    const [pending] = (await summary()).pending;
    expect(pending).toMatchObject({ title: "Наушники", amount: 5_000_00, categoryTitle: expect.any(String) });
    expect((await summary()).today.spent).toBe(0);

    const reminded = new Set<number>();
    const early = new Date(Date.now() + THINK_MS / 2);
    expect(await purchaseReminders(store.finance, reminded, "ru", early)).toEqual([]);
    const due = new Date(Date.now() + THINK_MS + 60_000);
    const [notice] = await purchaseReminders(store.finance, reminded, "ru", due);
    expect(notice!.title).toMatch(/^Всё ещё хотите Наушники за 5000\s₴\?$/);
    expect(await purchaseReminders(store.finance, reminded, "ru", due)).toEqual([]);
    // Missed by hours (the app was closed): no late reminder.
    expect(
      await purchaseReminders(store.finance, new Set(), "ru", new Date(Date.now() + 3 * THINK_MS + 3_600_000))
    ).toEqual([]);

    await decidePurchase(store.finance, pending!.id, "buy");
    const after = await summary();
    expect(after.pending).toEqual([]);
    expect(after.today.spent).toBe(5_000_00);
    await expect(decidePurchase(store.finance, pending!.id, "skip")).rejects.toMatchObject({ code: "notFound" });
  });

  it("lets a purchase being thought over go", async () => {
    await purchase(2_000_00, "wait");
    const [pending] = (await summary()).pending;
    await decidePurchase(store.finance, pending!.id, "skip");
    expect(await summary()).toMatchObject({ pending: [], saved: 2_000_00 });
  });
});
