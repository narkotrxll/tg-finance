import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetStore } from "./budget-store";
import {
  addMember,
  createInvite,
  getFamily,
  removeMember,
  renameMember,
  setMemberAlerts,
  setMemberLimit,
} from "./family";
import { addOperation, listOperations } from "./operations";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("family", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-family-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, { monthlyIncomeCents: 30_000_00, payday: { type: "last_day" }, currency: "UAH" }, "ru");
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  const buy = (amountCents: number, memberId?: string) =>
    addOperation(store.finance, { amountCents, title: "Кава", category: "fun_food", memberId }, "ru");
  const family = async () => (await getFamily(store.finance, false))!;

  it("is a budget of one, with nobody named on operations", async () => {
    await buy(100_00);
    const { members, total } = await family();
    expect(members).toMatchObject([{ id: DESKTOP_HOUSEHOLD, owner: true, name: null, spent: 100_00, count: 1 }]);
    expect(total).toBe(100_00);
    const page = await listOperations(store.finance, {}, "ru");
    expect(page.items[0]?.member).toBeNull();
  });

  it("splits spending by who paid, filters by them and checks their limit", async () => {
    await buy(100_00);
    await renameMember(store.finance, DESKTOP_HOUSEHOLD, "Саша");
    const anna = await addMember(store.finance, "Аня");
    await setMemberLimit(store.finance, anna, 1_000_00);
    const added = await buy(250_00, anna);
    expect(added).toMatchObject({ status: "added", operation: { member: { id: anna, name: "Аня", owner: false } } });

    const { members, total } = await family();
    expect(members.map((m) => [m.name, m.spent, m.limit, m.local])).toEqual([
      ["Саша", 100_00, null, false],
      ["Аня", 250_00, 1_000_00, true],
    ]);
    expect(total).toBe(350_00);

    const mine = await listOperations(store.finance, { memberId: DESKTOP_HOUSEHOLD }, "ru");
    expect(mine.items.map((o) => [o.amount, o.member?.name])).toEqual([[100_00, "Саша"]]);
    const hers = await listOperations(store.finance, { memberId: anna }, "ru");
    expect(hers.items.map((o) => o.amount)).toEqual([250_00]);
  });

  it("refuses an unknown payer, Telegram settings for a member without Telegram and removing the owner", async () => {
    await expect(buy(100_00, "local:nobody")).rejects.toMatchObject({ code: "notFound" });
    const anna = await addMember(store.finance, "Аня");
    await expect(setMemberAlerts(store.finance, anna, "all")).rejects.toMatchObject({ code: "invalidInput" });
    await expect(removeMember(store.finance, DESKTOP_HOUSEHOLD)).rejects.toMatchObject({ code: "invalidInput" });
    await removeMember(store.finance, anna);
    expect((await family()).members).toHaveLength(1);
  });

  it("invites through the bot only with the bot's database", async () => {
    await expect(createInvite(store.finance, false)).rejects.toMatchObject({ code: "needsBotDatabase" });
    const invite = await createInvite(store.finance, true);
    expect(invite.command).toBe(`/start join_${invite.code}`);
    expect(await store.finance.household.isInviteUsable(invite.code)).toBe(true);
  });
});
