import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { removeDuplicateBankOperations } from "@bublik/core/db/dedupe.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { sumSpending } from "@bublik/core/engine/ledger.js";
import { MonobankService, type MonobankStatementItem } from "@bublik/core/services/monobank.js";
import { MonobankSync } from "@bublik/core/services/monobank_sync.js";

const OWNER = "100";
const PARTNER = "200";
const NOW = new Date(2026, 10, 27, 14, 0, 0);
const nowSec = () => Math.floor(Date.now() / 1000);

function item(partial: Partial<MonobankStatementItem>): MonobankStatementItem {
  return {
    id: "op",
    time: nowSec() - 120,
    description: "Наш Край",
    mcc: 5499,
    originalMcc: 5499,
    amount: -41240,
    operationAmount: -41240,
    currencyCode: 980,
    commissionRate: 0,
    cashbackAmount: 0,
    balance: 1_000_000,
    hold: false,
    ...partial,
  };
}

describe("A card used by a partner through shared access", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;
  let sync: MonobankSync;
  let card: schema.MonobankAccount;

  async function feed(items: MonobankStatementItem[]) {
    vi.spyOn(MonobankService, "getStatement").mockResolvedValueOnce(items);
    const fresh = (await fs.getMonobankAccounts(OWNER)).find((a) => a.id === card.id)!;
    return sync.syncAccount(fresh, { notify: false });
  }

  const counted = async () => (await fs.getRecentTransactions(OWNER, 50)).filter((t) => t.source === "monobank");

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    fs = new FinanceService(drizzle(sqlite, { schema }));
    sync = new MonobankSync(fs);
    await fs.ensureProfile(OWNER, "ru");
    const code = await fs.household.createInvite(OWNER, OWNER, "Саша");
    await fs.household.acceptInvite(code, PARTNER, "Аліна");
    card = await fs.addMonobankAccount({
      userId: OWNER,
      memberId: OWNER,
      token: "token_owner",
      accountName: "Чорна ••9151",
      accountId: "acc_owner",
      iban: "UA01",
      lastSyncTime: nowSec() - 3600,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    sqlite.close();
  });

  it("stores a payment listed twice (settled copy and a hold) once", async () => {
    const time = nowSec() - 300;
    await feed([
      item({ id: "BI9sOCd6g9xQ1vf0uQ", time }),
      item({ id: "IMsrAWsCC_BSMct8bpVQUiMmCqU", time, hold: true }),
    ]);
    const txs = await counted();
    expect(txs).toHaveLength(1);
    expect(txs[0].externalId).toBe("BI9sOCd6g9xQ1vf0uQ");
    expect(txs[0].isHold).toBe(false);
    expect(sumSpending(txs)).toBe(41240);

    // Read again by the next poll: still one
    await feed([
      item({ id: "IMsrAWsCC_BSMct8bpVQUiMmCqU", time, hold: true }),
      item({ id: "BI9sOCd6g9xQ1vf0uQ", time }),
    ]);
    expect(await counted()).toHaveLength(1);
  });

  it("follows the settled copy when the hold arrived first", async () => {
    const time = nowSec() - 300;
    await feed([item({ id: "long_hold_id", time, hold: true })]);
    await feed([item({ id: "short_id", time })]);
    let txs = await counted();
    expect(txs).toHaveLength(1);
    expect(txs[0].externalId).toBe("short_id");
    expect(txs[0].isHold).toBe(false);

    // The hold copy shows up again unchanged: it must not turn the operation back into a hold
    await feed([item({ id: "long_hold_id", time, hold: true }), item({ id: "short_id", time })]);
    txs = await counted();
    expect(txs).toHaveLength(1);
    expect(txs[0].isHold).toBe(false);
  });

  it("keeps two different purchases with the same amount a few seconds apart", async () => {
    const time = nowSec() - 300;
    await feed([
      item({ id: "a", time, description: "PlayStation" }),
      item({ id: "b", time: time + 10, description: "PlayStation" }),
    ]);
    expect(await counted()).toHaveLength(2);
  });

  it("removes copies stored by older versions on start", async () => {
    const time = nowSec() - 300;
    await feed([item({ id: "first", time })]);
    // An older version stored the hold copy as a second operation
    sqlite
      .prepare(
        `INSERT INTO transactions (user_id, amount, category, item_name, status, is_impulse_override, created_at, external_id,
           source, kind, direction, member_id, account_ref, mcc, is_hold)
         VALUES (?, 41240, 'groceries', 'Наш Край', 'approved_spent', 0, ?, 'second', 'monobank', 'expense', 'out', ?, ?, 5499, 1)`
      )
      .run(OWNER, time, OWNER, card.id);
    expect(await counted()).toHaveLength(2);

    expect(removeDuplicateBankOperations(sqlite)).toBe(1);
    const txs = await counted();
    expect(txs).toHaveLength(1);
    expect(txs[0].externalId).toBe("first");
    expect(removeDuplicateBankOperations(sqlite)).toBe(0);

    // The removed copy is not imported again
    await feed([item({ id: "second", time, hold: true })]);
    expect(await counted()).toHaveLength(1);
  });

  it("deletes an operation for good: the next sync does not bring it back", async () => {
    const time = nowSec() - 300;
    await feed([item({ id: "x", time }), item({ id: "y", time: time + 60, description: "Аврора", amount: -14900 })]);
    const target = (await counted()).find((t) => t.externalId === "x")!;
    expect(await fs.bank.deleteOperation(target.id, OWNER)).not.toBeNull();
    expect(await fs.getTransaction(target.id)).toBeNull();

    await feed([item({ id: "x", time }), item({ id: "y", time: time + 60, description: "Аврора", amount: -14900 })]);
    const txs = await counted();
    expect(txs.map((t) => t.externalId)).toEqual(["y"]);
    // Another household cannot delete it
    expect(await fs.bank.deleteOperation(txs[0].id, PARTNER)).toBeNull();
  });

  it("moves a card and its operations to the partner", async () => {
    await feed([item({ id: "p1" }), item({ id: "p2", time: nowSec() - 60, amount: -5000, description: "Аврора" })]);
    expect(await fs.bank.setAccountMember(card.id, OWNER, PARTNER)).toBe(2);
    const txs = await counted();
    expect(txs.every((t) => t.memberId === PARTNER)).toBe(true);
    expect((await fs.getMonobankAccounts(OWNER))[0].memberId).toBe(PARTNER);

    // New operations of that card are the partner's too
    await feed([item({ id: "p3", time: nowSec() - 30, amount: -7000, description: "Сільпо" })]);
    expect((await counted()).find((t) => t.externalId === "p3")?.memberId).toBe(PARTNER);
    expect(await fs.bank.setAccountMember(9999, OWNER, PARTNER)).toBe(-1);
  });

  it("stops polling an account Monobank no longer lists (an account migration)", async () => {
    const fresh = await fs.addMonobankAccount({
      userId: OWNER,
      memberId: OWNER,
      token: "token_owner",
      accountName: "Чорна ••9151 (нова)",
      accountId: "acc_new",
      lastSyncTime: nowSec() - 3600,
    });
    vi.spyOn(MonobankService, "getClientInfo").mockResolvedValueOnce({
      clientId: "c",
      name: "Саша",
      accounts: [{ id: "acc_new", balance: 100_00, creditLimit: 0, type: "black", currencyCode: 980, maskedPan: [] }],
      jars: [],
    });
    await sync.refreshClientInfo("token_owner", await fs.getMonobankAccounts(OWNER));
    const accounts = await fs.getMonobankAccounts(OWNER);
    expect(accounts.find((a) => a.id === card.id)?.isTracked).toBe(false);
    expect(accounts.find((a) => a.id === fresh.id)?.isTracked).toBe(true);
  });
});
