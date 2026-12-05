import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fsNode from "node:fs";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { createHttpServer } from "../src/server/http.js";
import { createApiHandler } from "../src/server/api.js";
import { createStaticHandler } from "../src/server/static.js";
import { signInitData, validateInitData } from "../src/server/telegram-auth.js";

const BOT_TOKEN = "123456:TEST-token";
const OWNER = "100";
const PARTNER = "200";
const STRANGER = "999";

function initDataFor(userId: string, authDate = Math.floor(Date.now() / 1000), token = BOT_TOKEN) {
  return signInitData(
    {
      auth_date: String(authDate),
      query_id: "AAE",
      user: JSON.stringify({ id: Number(userId), first_name: "U" + userId, language_code: "ru" }),
    },
    token
  );
}

describe("Mini App sign-in (Telegram initData)", () => {
  it("accepts data signed with the bot token", () => {
    const result = validateInitData(initDataFor(OWNER), BOT_TOKEN);
    expect(result?.user.id).toBe(100);
  });

  it("rejects tampered, foreign, expired and empty data", () => {
    const tampered = initDataFor(OWNER).replace("U100", "U101");
    expect(validateInitData(tampered, BOT_TOKEN)).toBeNull();
    expect(validateInitData(initDataFor(OWNER, undefined, "999:other"), BOT_TOKEN)).toBeNull();
    const old = initDataFor(OWNER, Math.floor(Date.now() / 1000) - 2 * 86400);
    expect(validateInitData(old, BOT_TOKEN)).toBeNull();
    expect(validateInitData("", BOT_TOKEN)).toBeNull();
    expect(validateInitData("hash=zz", BOT_TOKEN)).toBeNull();
  });
});

describe("Mini App API", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;
  let server: http.Server;
  let base: string;
  let webDir: string;

  async function call(method: string, url: string, userId: string | null = OWNER, body?: unknown) {
    const res = await fetch(base + url, {
      method,
      headers: {
        ...(userId ? { Authorization: `tma ${initDataFor(userId)}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json, text, headers: res.headers };
  }

  async function bankExpense(amount: number, title: string, memberId = OWNER, mcc = 5411) {
    const account = (await fs.getMonobankAccounts(OWNER)).find((a) => a.memberId === memberId)!;
    const context = await fs.bank.getClassifierContext(OWNER);
    const res = await fs.bank.recordOperation({
      householdId: OWNER,
      account,
      context,
      defaultName: "Покупка",
      item: {
        id: `op_${title}_${amount}_${Math.random()}`,
        time: Math.floor(Date.now() / 1000) - 60,
        description: title,
        mcc,
        originalMcc: mcc,
        amount: -amount,
        operationAmount: -amount,
        currencyCode: 980,
        commissionRate: 0,
        cashbackAmount: 0,
        balance: 1_000_000,
        hold: false,
      },
    });
    return res!.tx;
  }

  beforeEach(async () => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    fs = new FinanceService(drizzle(sqlite, { schema }));

    webDir = fsNode.mkdtempSync(path.join(os.tmpdir(), "webapp-"));
    fsNode.mkdirSync(path.join(webDir, "assets"));
    fsNode.writeFileSync(path.join(webDir, "index.html"), "<!doctype html><title>app</title>");
    fsNode.writeFileSync(path.join(webDir, "assets", "app-abc.js"), "console.log(1)");

    server = createHttpServer({
      host: "127.0.0.1",
      port: 0,
      onMonobankWebhook: async () => {},
      handleApi: createApiHandler({
        financeService: fs,
        botToken: BOT_TOKEN,
        access: { allowedUserIds: new Set([OWNER]), password: "" },
        getBotUsername: () => "family_budget_bot",
      }),
      serveStatic: createStaticHandler(webDir),
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    await fs.ensureProfile(OWNER, "ru");
    const code = await fs.household.createInvite(OWNER, OWNER, "Саша");
    await fs.household.acceptInvite(code, PARTNER, "Маша");
    await fs.addMonobankAccount({
      userId: OWNER,
      memberId: OWNER,
      token: "t1",
      accountName: "Чорна ••1111",
      accountId: "a1",
      iban: "UA1",
      balance: 2_000_000,
    });
    await fs.addMonobankAccount({
      userId: OWNER,
      memberId: PARTNER,
      token: "t2",
      accountName: "Чорна ••2222",
      accountId: "a2",
      iban: "UA2",
      balance: 500_000,
    });
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    sqlite.close();
    fsNode.rmSync(webDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it("refuses requests without valid Telegram data or from strangers", async () => {
    expect((await call("GET", "/api/summary", null)).status).toBe(401);
    expect((await call("GET", "/api/summary", STRANGER)).status).toBe(403);
    // The partner is not in ALLOWED_USER_IDS, but family members are let in
    expect((await call("GET", "/api/summary", PARTNER)).status).toBe(200);
  });

  it("gives both partners the same shared budget", async () => {
    await bankExpense(45000, "Сільпо", OWNER);
    await bankExpense(25000, "McDonald's", PARTNER, 5814);

    const boot = await call("GET", "/api/bootstrap", PARTNER);
    expect(boot.json.householdId).toBe(OWNER);
    expect(boot.json.members.map((m: any) => m.name)).toEqual(["Саша", "Маша"]);
    expect(boot.json.members.find((m: any) => m.isMe).id).toBe(PARTNER);

    const summary = await call("GET", "/api/summary", PARTNER);
    expect(summary.json.mode).toBe("balance");
    expect(summary.json.today.spent).toBe(70000);
    expect(summary.json.today.byMember).toEqual({ [OWNER]: 45000, [PARTNER]: 25000 });
    expect(summary.json.bank.onCards).toBe(2_500_000);
    expect(summary.json.recent).toHaveLength(2);
  });

  it("records a cash purchase and warns about a likely duplicate of a card payment", async () => {
    await bankExpense(8000, "Кавʼярня");
    const dup = await call("POST", "/api/transactions", PARTNER, { amount: 8000, title: "кофе", category: "fun_food" });
    expect(dup.status).toBe(409);
    expect(dup.json.duplicate.title).toBe("Кавʼярня");

    const forced = await call("POST", "/api/transactions", PARTNER, {
      amount: 8000,
      title: "кофе",
      category: "fun_food",
      force: true,
    });
    expect(forced.status).toBe(200);
    expect(forced.json.tx.memberId).toBe(PARTNER);
    expect(forced.json.tx.status).toBe("approved_spent");

    const list = await call("GET", "/api/transactions?filter=spending");
    expect(list.json.items.map((tx: any) => tx.title)).toEqual(["кофе", "Кавʼярня"]);

    expect((await call("DELETE", `/api/transactions/${forced.json.tx.id}`)).json.ok).toBe(true);
    // A bank operation is deleted for good too (the bank sometimes lists a payment twice)
    const bankTx = list.json.items.find((tx: any) => tx.source === "monobank");
    expect((await call("DELETE", `/api/transactions/${bankTx.id}`)).json.ok).toBe(true);
    expect(await fs.getTransaction(bankTx.id)).toBeNull();
  });

  it("validates input", async () => {
    expect((await call("POST", "/api/transactions", OWNER, { amount: -5, title: "x" })).status).toBe(400);
    expect((await call("POST", "/api/transactions", OWNER, { amount: 100, title: "  " })).status).toBe(400);
    expect((await call("POST", "/api/transactions/999999", OWNER, { category: "groceries" })).status).toBe(404);
    expect((await call("GET", "/api/nope")).status).toBe(404);
  });

  it("re-labels an operation and learns from it", async () => {
    const a = await bankExpense(60000, "ФОП Коваленко", OWNER, 5999);
    await bankExpense(40000, "ФОП Коваленко", PARTNER, 5999);
    const res = await call("POST", `/api/transactions/${a.id}`, PARTNER, { category: "beauty" });
    expect(res.json.affected).toBe(2);
    expect(res.json.tx.category).toBe("beauty");

    const transfer = await call("POST", `/api/transactions/${a.id}`, OWNER, { kind: "transfer" });
    expect(transfer.json.tx.kind).toBe("transfer");
    expect((await call("POST", `/api/transactions/${a.id}`, OWNER, { kind: "bogus" })).status).toBe(400);
  });

  it("lets the partner's household only touch its own operations", async () => {
    await fs.ensureProfile(STRANGER, "ru");
    const foreign = await fs.createPendingTransaction({ userId: STRANGER, amountCents: 100, itemName: "x" });
    expect((await call("POST", `/api/transactions/${foreign.id}`, OWNER, { category: "groceries" })).status).toBe(404);
  });

  it("shows analytics by category, partner and day", async () => {
    await bankExpense(45000, "Сільпо", OWNER);
    await bankExpense(25000, "Сільпо", PARTNER);
    const stats = await call("GET", "/api/stats");
    expect(stats.json.total).toBe(70000);
    expect(stats.json.categories[0]).toMatchObject({ key: "groceries", amount: 70000, share: 100 });
    expect(stats.json.byMember).toEqual({ [OWNER]: 45000, [PARTNER]: 25000 });
    expect(stats.json.daily.at(-1).amount).toBe(70000);
    expect(stats.json.topMerchants[0]).toMatchObject({ title: "Сільпо", amount: 70000, count: 2 });
    expect((await call("GET", "/api/stats?period=previous")).status).toBe(200);
  });

  it("manages bills, goals with jars, accounts and family settings", async () => {
    const bill = await fs.addFixedObligation({
      userId: OWNER,
      name: "Інтернет",
      amountCents: 30000,
      category: "utilities",
      dueDayOfMonth: 1,
    });
    let plans = await call("GET", "/api/plans", PARTNER);
    expect(plans.json.bills[0]).toMatchObject({ id: bill.id, paidThisMonth: false });
    expect((await call("POST", `/api/bills/${bill.id}/paid`, PARTNER)).json.ok).toBe(true);
    plans = await call("GET", "/api/plans");
    expect(plans.json.bills[0].paidThisMonth).toBe(true);

    const jar = await fs.addMonobankAccount({
      userId: OWNER,
      memberId: OWNER,
      token: "t1",
      accountName: "Відпустка",
      accountId: "jar1",
      isJar: true,
      balance: 1_200_000,
    });
    const goal = await call("POST", "/api/goals", OWNER, { name: "Відпустка", target: 5_000_000, jarId: jar.id });
    plans = await call("GET", "/api/plans");
    expect(plans.json.goals.find((g: any) => g.id === goal.json.id)).toMatchObject({
      current: 1_200_000,
      jar: "Відпустка",
    });

    const settings = await call("GET", "/api/settings", PARTNER);
    expect(settings.json.family.isOwner).toBe(false);
    const card = settings.json.accounts.find((a: any) => a.name === "Чорна ••2222");
    expect((await call("POST", `/api/accounts/${card.id}`, PARTNER, { tracked: false })).json.ok).toBe(true);
    expect((await call("GET", "/api/summary")).json.bank.onCards).toBe(2_000_000);

    expect((await call("POST", "/api/family/alerts", PARTNER, { mode: "all" })).json.ok).toBe(true);
    expect((await fs.household.getMembers(OWNER)).find((m) => m.userId === PARTNER)?.partnerAlerts).toBe("all");

    expect((await call("POST", "/api/family/invite", PARTNER)).status).toBe(403);
    const invite = await call("POST", "/api/family/invite", OWNER);
    expect(invite.json.link).toMatch(/^https:\/\/t\.me\/family_budget_bot\?start=join_/);
  });

  it("handles a utility bill with a changing amount", async () => {
    const bill = await fs.addFixedObligation({
      userId: OWNER,
      name: "Комуналка",
      amountCents: 300_000,
      category: "utilities",
      dueDayOfMonth: 28,
    });
    const water = await bankExpense(120_000, "Київводоканал", OWNER, 4900);

    const linked = await call("POST", `/api/transactions/${water.id}`, PARTNER, { obligationId: bill.id });
    expect(linked.json.link).toEqual({ becameVariable: true, alsoLinked: 0 });
    expect(linked.json.tx.obligationId).toBe(bill.id);

    let plans = await call("GET", "/api/plans");
    expect(plans.json.bills[0]).toMatchObject({
      variable: true,
      paidAmount: 120_000,
      amount: 300_000,
      paidThisMonth: false,
      learnedMerchants: 1,
    });

    expect((await call("POST", `/api/bills/${bill.id}`, OWNER, { amountMode: "fixed" })).json.ok).toBe(true);
    plans = await call("GET", "/api/plans");
    expect(plans.json.bills[0]).toMatchObject({ variable: false, paidThisMonth: true });
    expect((await call("POST", `/api/bills/${bill.id}`, OWNER, { amountMode: "weird" })).status).toBe(400);

    const unlinked = await call("POST", `/api/transactions/${water.id}`, OWNER, { obligationId: null });
    expect(unlinked.json.tx.obligationId).toBeNull();
    plans = await call("GET", "/api/plans");
    expect(plans.json.bills[0].learnedMerchants).toBe(0);
  });

  it("serves the app files and keeps requests inside the build folder", async () => {
    const index = await call("GET", "/app/", null);
    expect(index.status).toBe(200);
    expect(index.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect((await call("GET", "/app/transactions", null)).text).toContain("<title>app</title>");
    const asset = await call("GET", "/app/assets/app-abc.js", null);
    expect(asset.headers.get("cache-control")).toContain("immutable");
    expect((await call("GET", "/app/..%2f..%2fetc%2fpasswd", null)).status).toBe(404);
    expect((await call("GET", "/app/missing.js", null)).status).toBe(404);
  });
});
