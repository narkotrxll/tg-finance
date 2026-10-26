import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MonobankService, type MonobankClientInfo } from "@bublik/core/services/monobank.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bankState, connectMonobank, removeBankAccount, setAccountTracked, syncNow, type BankContext } from "./bank";
import { BudgetStore } from "./budget-store";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

const TOKEN = "uTestToken_0123456789abcdefABCDEF-xyz";

const client: MonobankClientInfo = {
  clientId: "c1",
  name: "Test Client",
  accounts: [
    {
      id: "acc-black",
      balance: 1_500_00,
      creditLimit: 0,
      type: "black",
      currencyCode: 980,
      maskedPan: ["537541******4242"],
    },
    {
      id: "acc-usd",
      balance: 10_00,
      creditLimit: 0,
      type: "white",
      currencyCode: 840,
      maskedPan: ["444111******1111"],
    },
  ],
  jars: [{ id: "jar-1", title: "Відпустка", currencyCode: 980, balance: 2_000_00, goal: 10_000_00 }],
};

describe("bank", () => {
  let dir: string;
  let store: BudgetStore;
  let context: BankContext;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-bank-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    context = { finance: store.finance, sync: null, sharedWithBot: false };
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("links every card and jar of the client, and creates a budget when there is none", async () => {
    vi.spyOn(MonobankService, "getClientInfo").mockResolvedValue(client);

    expect(await connectMonobank(context, TOKEN, "uk")).toBe(3);

    const [profile] = await store.finance.getAllProfiles();
    expect(profile?.userId).toBe(DESKTOP_HOUSEHOLD);
    const state = await bankState(context);
    expect(state).toMatchObject({ sharedWithBot: false, syncedByBot: false });
    expect(state.accounts.map((a) => [a.last4, a.currency, a.isJar, a.isTracked])).toEqual([
      ["4242", "UAH", false, true],
      ["1111", "USD", false, false],
      [null, "UAH", true, true],
    ]);
    expect(state.accounts[0]?.balance).toBe(1_500_00);
  });

  it("links the cards to an existing budget, and a second time adds nothing", async () => {
    vi.spyOn(MonobankService, "getClientInfo").mockResolvedValue(client);
    await createBudget(store, { monthlyIncomeCents: 30_000_00, payday: { type: "last_day" }, currency: "UAH" }, "uk");
    expect(await connectMonobank(context, TOKEN, "uk")).toBe(3);
    expect(await connectMonobank(context, TOKEN, "uk")).toBe(0);
    expect(await store.finance.getAllProfiles()).toHaveLength(1);
  });

  it("explains why a token was refused", async () => {
    const info = vi.spyOn(MonobankService, "getClientInfo");
    info.mockRejectedValueOnce(new Error("INVALID_TOKEN"));
    await expect(connectMonobank(context, TOKEN, "uk")).rejects.toMatchObject({ code: "invalidToken" });
    info.mockRejectedValueOnce(new Error("RATE_LIMIT"));
    await expect(connectMonobank(context, TOKEN, "uk")).rejects.toMatchObject({ code: "rateLimited" });
    info.mockRejectedValueOnce(new Error("fetch failed"));
    await expect(connectMonobank(context, TOKEN, "uk")).rejects.toMatchObject({ code: "bankUnavailable" });
    expect(await store.finance.getAllProfiles()).toHaveLength(0);
  });

  it("removes a card", async () => {
    vi.spyOn(MonobankService, "getClientInfo").mockResolvedValue(client);
    await connectMonobank(context, TOKEN, "uk");
    const [first] = (await bankState(context)).accounts;
    await removeBankAccount(context, first!.id);
    expect((await bankState(context)).accounts).toHaveLength(2);
    await expect(removeBankAccount(context, first!.id)).rejects.toMatchObject({ code: "notFound" });
  });

  it("counts an account in the budget or leaves it out", async () => {
    vi.spyOn(MonobankService, "getClientInfo").mockResolvedValue(client);
    await connectMonobank(context, TOKEN, "uk");
    const [black] = (await bankState(context)).accounts;
    await setAccountTracked(context, black!.id, false);
    expect((await bankState(context)).accounts[0]?.isTracked).toBe(false);
    await expect(setAccountTracked(context, 999, true)).rejects.toMatchObject({ code: "notFound" });
  });

  it("links cards with the bot's database too, and leaves syncing to the bot while it runs", async () => {
    vi.spyOn(MonobankService, "getClientInfo").mockResolvedValue(client);
    const bot = { ...context, sharedWithBot: true };
    expect(await connectMonobank(bot, TOKEN, "uk")).toBe(3);
    expect(await bankState(bot)).toMatchObject({ sharedWithBot: true, syncedByBot: false });

    await store.finance.claimSyncLease("bot", { preferred: true, ttlMs: 90_000 });
    expect((await bankState(bot)).syncedByBot).toBe(true);
    await expect(syncNow(bot)).rejects.toMatchObject({ code: "bankSyncedByBot" });
    // With the app's own database a stray lease means nothing.
    expect((await bankState(context)).syncedByBot).toBe(false);
  });
});
