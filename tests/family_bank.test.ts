import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { MonobankService, type MonobankStatementItem } from "@bublik/core/services/monobank.js";
import { MonobankSyncScheduler } from "../src/scheduler/monobank_sync.js";
import { currencyRates } from "@bublik/core/services/currency.js";

const OWNER = "100";
const PARTNER = "200";
const NOW = new Date(2026, 9, 3, 12, 0, 0); // Saturday, Oct 3 2026, noon
const nowSec = () => Math.floor(Date.now() / 1000);

let seq = 0;
function item(partial: Partial<MonobankStatementItem>): MonobankStatementItem {
  seq++;
  return {
    id: `op_${seq}`,
    time: nowSec() - 60,
    description: "Покупка",
    mcc: 5411,
    originalMcc: 5411,
    amount: -10000,
    operationAmount: partial.amount ?? -10000,
    currencyCode: 980,
    commissionRate: 0,
    cashbackAmount: 0,
    balance: 1_000_000,
    hold: false,
    ...partial,
  };
}

describe("Family budget with two Monobank cards", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;
  let scheduler: MonobankSyncScheduler;
  let sent: Array<{ to: string; text: string }>;

  /** `balance` as client-info reports it now; without it the balance comes from the statement. */
  async function linkCard(memberId: string, accountId: string, iban: string, balance?: number) {
    return fs.addMonobankAccount({
      userId: OWNER,
      memberId,
      token: `token_${memberId}`,
      accountName: memberId === OWNER ? "Чорна ••1111" : "Чорна ••2222",
      accountId,
      iban,
      balance,
      lastSyncTime: nowSec() - 3600,
    });
  }

  /** Feeds operations to one card through the real sync code path. */
  async function sync(account: schema.MonobankAccount, items: MonobankStatementItem[], notify = false) {
    vi.spyOn(MonobankService, "getStatement").mockResolvedValueOnce(items);
    return scheduler.syncAccount(account, { notify });
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    fs = new FinanceService(drizzle(sqlite, { schema }));
    sent = [];
    scheduler = new MonobankSyncScheduler(fs, async (to, text) => {
      sent.push({ to, text });
    });

    await fs.ensureProfile(OWNER, "ru");
    const code = await fs.household.createInvite(OWNER, OWNER, "Саша");
    const joined = await fs.household.acceptInvite(code, PARTNER, "Маша");
    expect(joined).toEqual({ ok: true, householdId: OWNER });
  });

  afterEach(() => {
    scheduler.stop();
    sqlite.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("shares one budget between both partners", async () => {
    expect(await fs.household.resolveHouseholdId(PARTNER)).toBe(OWNER);
    expect(await fs.household.getMemberIds(OWNER)).toEqual([OWNER, PARTNER]);
    const names = await fs.household.getMemberNames(OWNER);
    expect(names.get(PARTNER)).toBe("Маша");
  });

  it("rejects used, expired and own invites", async () => {
    const code = await fs.household.createInvite(OWNER, OWNER);
    expect(await fs.household.acceptInvite(code, OWNER)).toEqual({ ok: false, reason: "own" });
    expect((await fs.household.acceptInvite(code, "300")).ok).toBe(true);
    expect(await fs.household.acceptInvite(code, "400")).toEqual({ ok: false, reason: "used" });

    const old = await fs.household.createInvite(OWNER, OWNER);
    vi.setSystemTime(new Date(NOW.getTime() + 25 * 60 * 60 * 1000));
    expect(await fs.household.acceptInvite(old, "500")).toEqual({ ok: false, reason: "expired" });
  });

  it("moves the partner's earlier cards and purchases into the shared budget", async () => {
    await fs.ensureProfile("300", "ru");
    await fs.addMonobankAccount({ userId: "300", token: "t3", accountName: "Карта", accountId: "acc_300" });
    await fs.recordMonobankExpense({
      userId: "300",
      memberId: "300",
      amountCents: 5000,
      itemName: "Кава",
      category: "fun_food",
      externalId: "x300",
      cardLabel: "Карта",
    });
    const code = await fs.household.createInvite(OWNER, OWNER);
    await fs.household.acceptInvite(code, "300");

    expect((await fs.getMonobankAccounts(OWNER)).some((a) => a.accountId === "acc_300")).toBe(true);
    expect((await fs.getRecentTransactions(OWNER)).some((tx) => tx.externalId === "x300")).toBe(true);
    // The old solo profile no longer gets its own digests
    expect(await fs.household.isActiveBudget("300")).toBe(false);
  });

  it("does not count a transfer from one partner to the other as spending", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 2_000_000);
    const hers = await linkCard(PARTNER, "acc_partner", "UA222", 100_000);

    await sync(mine, [item({ id: "out1", amount: -300000, mcc: 4829, description: "Переказ на картку" })]);
    let telemetry = await fs.getFinancialTelemetry(OWNER);
    expect(telemetry?.todaySpent).toBe(300000); // looks like spending until the other half arrives

    await sync(hers, [item({ id: "in1", amount: 300000, mcc: 4829, description: "Від: Олександр К." })]);
    telemetry = await fs.getFinancialTelemetry(OWNER);
    expect(telemetry?.todaySpent).toBe(0);

    const txs = await fs.getRecentTransactions(OWNER);
    expect(
      txs
        .filter((tx) => tx.kind === "transfer")
        .map((tx) => tx.externalId)
        .sort()
    ).toEqual(["in1", "out1"]);
  });

  it("recognizes a transfer to the partner's IBAN right away", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 2_000_000);
    const hers = await linkCard(PARTNER, "acc_partner", "UA222", 100_000);
    await sync(mine, [item({ id: "to_her", amount: -50000, mcc: 4829, description: "Маша", counterIban: "UA222" })]);
    expect((await fs.getFinancialTelemetry(OWNER))?.todaySpent).toBe(0);

    // Her side arrives without an IBAN: it is paired with the transfer and is not income either
    await sync(hers, [item({ id: "from_him", amount: 50000, mcc: 4829, description: "Від: Олександр К." })]);
    const received = (await fs.getRecentTransactions(OWNER)).find((tx) => tx.externalId === "from_him");
    expect(received?.kind).toBe("transfer");
  });

  it("splits today's spending by partner and tells each one about their own purchase", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 2_000_000);
    const hers = await linkCard(PARTNER, "acc_partner", "UA222", 500_000);
    await sync(mine, [item({ amount: -45000, description: "Сільпо" })], true);
    await sync(hers, [item({ amount: -25000, description: "McDonald's", mcc: 5814 })], true);

    const telemetry = await fs.getFinancialTelemetry(OWNER);
    expect(telemetry?.spentTodayByMember).toEqual({ [OWNER]: 45000, [PARTNER]: 25000 });
    // Default partner alerts are "large only": small purchases reach only the payer
    expect(sent.map((m) => m.to)).toEqual([OWNER, PARTNER]);
    expect(sent[1].text).toContain("McDonald");
    expect(sent[1].text).toContain("Маша");

    await fs.household.setPartnerAlerts(PARTNER, "all");
    sent = [];
    await sync(mine, [item({ amount: -30000, description: "АТБ" })], true);
    expect(sent.map((m) => m.to).sort()).toEqual([OWNER, PARTNER]);
  });

  it("plans the daily limit from the card balances and the recognized salary", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111");
    // Salary arrived on Sep 25 (inside the first month of history)
    await sync(mine, [
      item({
        id: "salary_sep",
        time: Math.floor(new Date(2026, 8, 25, 10).getTime() / 1000),
        amount: 4_000_000,
        mcc: 4829,
        description: "ТОВ Ромашка",
        counterIban: "UA999",
        balance: 4_000_000,
      }),
      item({ id: "rent", amount: -1_000_000, mcc: 4829, description: "Переказ: Іван", balance: 2_200_000 }),
    ]);

    const salaryTx = (await fs.getRecentTransactions(OWNER)).find((tx) => tx.externalId === "salary_sep")!;
    expect(salaryTx.kind).toBe("income");
    await fs.bank.markSalary(salaryTx, "зарплаты (Саша)");

    await fs.addFixedObligation({
      userId: OWNER,
      name: "Інтернет",
      amountCents: 30000,
      category: "utilities",
      dueDayOfMonth: 10,
    });

    const telemetry = (await fs.getFinancialTelemetry(OWNER))!;
    expect(telemetry.budgetMode).toBe("balance");
    expect(telemetry.bank?.salaryRecognized).toBe(true);
    expect(telemetry.nextPayday).toEqual(new Date(2026, 9, 25));
    expect(telemetry.daysUntilPayday).toBe(22);
    // 22 000 on the card + 10 000 spent today − 300 internet bill due on the 10th
    expect(telemetry.bank?.reservedObligations).toBe(30000);
    expect(telemetry.dailySafeToSpend).toBe(Math.floor((2_200_000 + 1_000_000 - 30000) / 22));
    expect(telemetry.remainingToday).toBe(0); // the 10 000 rent transfer was today
  });

  it("reports how much is missing until payday instead of hiding it behind a zero", async () => {
    // 2 000 on the card, an 8 000 rent bill due before payday: 6 000 short
    await linkCard(OWNER, "acc_owner", "UA111", 200_000);
    await fs.addFixedObligation({
      userId: OWNER,
      name: "Оренда",
      amountCents: 800_000,
      category: "housing",
      dueDayOfMonth: 10,
    });

    const telemetry = (await fs.getFinancialTelemetry(OWNER))!;
    expect(telemetry.budgetMode).toBe("balance");
    expect(telemetry.dailySafeToSpend).toBe(0);
    expect(telemetry.remainingFreeDisposable).toBe(0);
    expect(telemetry.shortfall).toBe(600_000);
  });

  it("has no shortfall while there is enough money", async () => {
    await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
    expect((await fs.getFinancialTelemetry(OWNER))!.shortfall).toBe(0);
  });

  it("does not reduce the daily limit with a bill the budget already reserved", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 1_000_000);
    const internet = await fs.addFixedObligation({
      userId: OWNER,
      name: "Київстар",
      amountCents: 25000,
      category: "utilities",
      dueDayOfMonth: 10,
    });
    await sync(mine, [item({ amount: -25000, mcc: 4814, description: "Київстар", balance: 975_000 })]);

    const telemetry = (await fs.getFinancialTelemetry(OWNER))!;
    expect(telemetry.todaySpent).toBe(0);
    expect(telemetry.bank?.upcomingObligations.some((o) => o.id === internet.id && o.date.getMonth() === 9)).toBe(
      false
    );
  });

  it("learns which card payment is the rent and finds it by itself next month", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
    const rent = await fs.addFixedObligation({
      userId: OWNER,
      name: "Оренда",
      amountCents: 1_500_000,
      category: "housing",
      dueDayOfMonth: 3,
    });
    await sync(mine, [item({ id: "rent_oct", amount: -1_500_000, mcc: 4829, description: "Переказ: Іван Петренко" })]);
    const octRent = (await fs.getRecentTransactions(OWNER)).find((tx) => tx.externalId === "rent_oct")!;
    expect(octRent.obligationId).toBeNull();
    await fs.bank.linkObligation(octRent, rent.id, true);

    vi.setSystemTime(new Date(2026, 10, 3, 12));
    await sync(mine, [item({ id: "rent_nov", amount: -1_480_000, mcc: 4829, description: "Переказ: Іван Петренко" })]);
    const novRent = (await fs.getRecentTransactions(OWNER)).find((tx) => tx.externalId === "rent_nov")!;
    expect(novRent.obligationId).toBe(rent.id);
  });

  describe("bills with a changing amount (utilities)", () => {
    const at = (month: number, day: number) => Math.floor(new Date(2026, month - 1, day, 12).getTime() / 1000);
    const find = async (id: string) => (await fs.getRecentTransactions(OWNER, 200)).find((tx) => tx.externalId === id)!;
    const utilities = async (state?: Awaited<ReturnType<typeof fs.bank.getObligationsWithPayments>>) =>
      (state ?? (await fs.bank.getObligationsWithPayments(OWNER))).find((o) => o.name === "Комуналка")!;

    it("learns every utility company from one tap each and sets aside only the unpaid rest", async () => {
      const mine = await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
      const bill = await fs.addFixedObligation({
        userId: OWNER,
        name: "Комуналка",
        amountCents: 300_000,
        category: "utilities",
        dueDayOfMonth: 20,
      });

      // Water: far from the typed 3 000 → the bill becomes variable
      await sync(mine, [
        item({ id: "water_oct", amount: -120_000, mcc: 4900, description: "Київводоканал", time: at(10, 2) }),
      ]);
      const water = await fs.bank.linkObligation(await find("water_oct"), bill.id, true);
      expect(water).toMatchObject({ becameVariable: true, alsoLinked: 0 });

      // Gas is another company: one more tap, the first one is not forgotten
      await sync(mine, [
        item({ id: "gas_oct", amount: -150_000, mcc: 4900, description: "Нафтогаз", time: at(10, 3) }),
      ]);
      await fs.bank.linkObligation(await find("gas_oct"), bill.id, true);
      expect((await utilities()).patterns).toEqual(["київводоканал", "нафтогаз"]);

      // Neither payment cuts the daily limit; only 300 of the expected 3 000 is still set aside
      const telemetry = (await fs.getFinancialTelemetry(OWNER))!;
      expect(telemetry.todaySpent).toBe(0);
      const reserved = telemetry.bank!.upcomingObligations.find((o) => o.id === bill.id && o.date.getMonth() === 9);
      expect(reserved?.amount).toBe(30_000);
    });

    it("finds next month's payments by itself, whatever their amount, and learns the usual total", async () => {
      const mine = await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
      const bill = await fs.addFixedObligation({
        userId: OWNER,
        name: "Комуналка",
        amountCents: 300_000,
        category: "utilities",
        dueDayOfMonth: 20,
      });
      await sync(mine, [
        item({ id: "water_oct", amount: -120_000, mcc: 4900, description: "Київводоканал", time: at(10, 2) }),
      ]);
      await fs.bank.linkObligation(await find("water_oct"), bill.id, true);

      vi.setSystemTime(new Date(2026, 10, 3, 12));
      await sync(mine, [
        item({ id: "water_nov", amount: -95_000, mcc: 4900, description: "Київводоканал", time: at(11, 2) }),
        item({ id: "water_nov_2", amount: -40_000, mcc: 4900, description: "Київводоканал", time: at(11, 3) }),
      ]);
      expect((await find("water_nov")).obligationId).toBe(bill.id);
      expect((await find("water_nov_2")).obligationId).toBe(bill.id); // a second payment in the month counts too

      // October is finished: the expected amount is now what was really paid, not the typed 3 000
      expect((await utilities()).expectedAmount).toBe(120_000);
    });

    it("links last month's payments to the same company right away", async () => {
      const mine = await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
      const bill = await fs.addFixedObligation({
        userId: OWNER,
        name: "Комуналка",
        amountCents: 300_000,
        category: "utilities",
        dueDayOfMonth: 20,
      });
      await sync(mine, [
        item({ id: "power_sep", amount: -210_000, mcc: 4900, description: "YASNO", time: at(9, 12) }),
        item({ id: "power_oct", amount: -180_000, mcc: 4900, description: "YASNO", time: at(10, 2) }),
      ]);
      const result = await fs.bank.linkObligation(await find("power_oct"), bill.id, true);
      expect(result?.alsoLinked).toBe(1);
      expect((await find("power_sep")).obligationId).toBe(bill.id);
      expect((await utilities()).expectedAmount).toBe(210_000);
    });

    it("forgets a wrongly linked company", async () => {
      const mine = await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
      const bill = await fs.addFixedObligation({
        userId: OWNER,
        name: "Комуналка",
        amountCents: 300_000,
        category: "utilities",
        dueDayOfMonth: 20,
      });
      await sync(mine, [item({ id: "shop", amount: -60_000, mcc: 5411, description: "Сільпо", time: at(10, 2) })]);
      await fs.bank.linkObligation(await find("shop"), bill.id, true);
      await fs.bank.unlinkObligation(await find("shop"));
      expect((await find("shop")).obligationId).toBeNull();
      expect((await utilities()).patterns).toEqual([]);

      await sync(mine, [item({ id: "shop2", amount: -50_000, mcc: 5411, description: "Сільпо", time: at(10, 3) })]);
      expect((await find("shop2")).obligationId).toBeNull();
    });

    it("keeps a fixed bill fixed: one payment a month, close to the usual amount", async () => {
      const mine = await linkCard(OWNER, "acc_owner", "UA111", 5_000_000);
      const rent = await fs.addFixedObligation({
        userId: OWNER,
        name: "Оренда",
        amountCents: 1_500_000,
        category: "housing",
        dueDayOfMonth: 3,
      });
      await sync(mine, [
        item({ id: "rent_oct", amount: -1_500_000, mcc: 4829, description: "Переказ: Іван", time: at(10, 2) }),
      ]);
      const result = await fs.bank.linkObligation(await find("rent_oct"), rent.id, true);
      expect(result?.becameVariable).toBe(false);

      // Another transfer to the landlord the same month is not the rent
      await sync(mine, [
        item({ id: "extra", amount: -1_500_000, mcc: 4829, description: "Переказ: Іван", time: at(10, 3) }),
      ]);
      expect((await find("extra")).obligationId).toBeNull();
    });
  });

  it("counts an ATM withdrawal once, even when the cash purchases are typed later", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 1_000_000);
    await sync(mine, [item({ amount: -100000, mcc: 6011, description: "Банкомат" })]);
    expect((await fs.getFinancialTelemetry(OWNER))?.todaySpent).toBe(100000);

    const coffee = await fs.createPendingTransaction({
      userId: OWNER,
      memberId: PARTNER,
      amountCents: 8000,
      itemName: "кофе",
      category: "fun_food",
    });
    await fs.approveTransaction(coffee.id);
    expect((await fs.getFinancialTelemetry(OWNER))?.todaySpent).toBe(100000);

    const stats = await fs.getCategoryStatistics(OWNER);
    expect(stats.stats.find((c) => c.category === "cash")?.amountCents).toBe(92000);
    expect(stats.stats.find((c) => c.category === "fun_food")?.amountCents).toBe(8000);
    expect(stats.totalSpent).toBe(100000);
  });

  it("subtracts refunds and updates a hold when it settles", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 1_000_000);
    await sync(mine, [item({ id: "buy", amount: -50000, mcc: 5732, description: "Rozetka", hold: true })]);
    await sync(mine, [item({ id: "buy", amount: -52000, mcc: 5732, description: "Rozetka", hold: false })]);
    expect((await fs.getFinancialTelemetry(OWNER))?.todaySpent).toBe(52000);

    await sync(mine, [item({ amount: 52000, mcc: 5732, description: "Rozetka" })]);
    expect((await fs.getFinancialTelemetry(OWNER))?.todaySpent).toBe(0);
  });

  it("remembers a new category for the merchant, past and future", async () => {
    const mine = await linkCard(OWNER, "acc_owner", "UA111", 1_000_000);
    await sync(mine, [
      item({ id: "a", amount: -60000, mcc: 5999, description: "ФОП Коваленко" }),
      item({ id: "b", amount: -40000, mcc: 5999, description: "ФОП Коваленко" }),
    ]);
    const first = (await fs.getRecentTransactions(OWNER)).find((tx) => tx.externalId === "a")!;
    expect(await fs.bank.setCategory(first, "beauty")).toBe(2);

    await sync(mine, [item({ id: "c", amount: -50000, mcc: 5999, description: "ФОП Коваленко" })]);
    const txs = await fs.getRecentTransactions(OWNER);
    expect(
      txs
        .filter((tx) => tx.category === "beauty")
        .map((tx) => tx.externalId)
        .sort()
    ).toEqual(["a", "b", "c"]);
  });

  it("does not move the cursor when an operation could not be stored", async () => {
    const usd = await fs.addMonobankAccount({
      userId: OWNER,
      memberId: OWNER,
      token: "token_usd",
      accountName: "USD",
      accountId: "acc_usd",
      currencyCode: 840,
      lastSyncTime: nowSec() - 3600,
    });
    vi.spyOn(MonobankService, "getCurrencyRates").mockRejectedValue(new Error("offline"));
    await sync(usd, [item({ amount: -1000, currencyCode: 840, operationAmount: -1000 })]);
    expect((await fs.getMonobankAccount(usd.id))?.lastSyncTime).toBe(usd.lastSyncTime);

    currencyRates.load([{ currencyCodeA: 840, currencyCodeB: 980, date: 0, rateBuy: 41, rateSell: 42 }]);
    await sync(usd, [item({ id: "usd_ok", amount: -1000, currencyCode: 840, operationAmount: -1000 })]);
    const tx = (await fs.getRecentTransactions(OWNER)).find((t) => t.externalId === "usd_ok")!;
    expect(tx.amount).toBe(41500); // $10 at 41.5
    expect((await fs.getMonobankAccount(usd.id))?.lastSyncTime).toBeGreaterThan(usd.lastSyncTime!);
  });

  it("imports an operation pushed by the Monobank webhook", async () => {
    await linkCard(OWNER, "acc_owner", "UA111", 1_000_000);
    await scheduler.handleWebhook({
      type: "StatementItem",
      data: {
        account: "acc_owner",
        statementItem: item({ id: "hook1", amount: -12000, description: "Uklon", mcc: 4121 }),
      },
    });
    const tx = (await fs.getRecentTransactions(OWNER)).find((t) => t.externalId === "hook1");
    expect(tx?.category).toBe("transport");
    expect(sent).toHaveLength(1);
  });
});
