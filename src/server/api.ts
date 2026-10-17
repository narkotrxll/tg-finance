// JSON API of the Mini App. Every request carries Telegram's signed launch data
// ("Authorization: tma <initData>"); the user is resolved to their household like in the bot.
import type http from "node:http";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { Transaction, TransactionKind } from "@bublik/core/db/schema.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { periodKey, dateInMonth } from "@bublik/core/engine/cashflow.js";
import { discretionaryAmount, isCounted, spendingAmount } from "@bublik/core/engine/ledger.js";
import { startOfLocalDay } from "@bublik/core/engine/time.js";
import { normalizeMerchant } from "@bublik/core/services/bank_classifier.js";
import { PICKABLE_CATEGORIES } from "../bot/bank_notifications.js";
import { SupportedLanguage, languageFromTelegram, t } from "@bublik/core/i18n/translations.js";
import { isAllowedUser, type AccessPolicy } from "../security/access.js";
import { validateInitData } from "./telegram-auth.js";

export interface ApiOptions {
  financeService: FinanceService;
  botToken: string;
  access: AccessPolicy;
  /** e.g. "my_budget_bot", for invite links. */
  getBotUsername: () => string | null;
}

interface RequestContext {
  memberId: string;
  householdId: string;
  lang: SupportedLanguage;
  currency: string;
  url: URL;
  body: any;
}

class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public extra: Record<string, unknown> = {}
  ) {
    super(code);
  }
}

const MAX_BODY_BYTES = 64 * 1024;
/** Member identity colors live in the app theme (validated categorical slots); the API sends the slot. */
const MEMBER_COLORS = 4;
const SETTABLE_KINDS: TransactionKind[] = ["transfer", "savings", "expense", "income"];
const MAX_AMOUNT_CENTS = 100_000_000_00;

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new ApiError(413, "body_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new ApiError(400, "bad_json"));
      }
    });
    req.on("error", reject);
  });
}

function send(res: http.ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

function categoryMeta(key: string, lang: SupportedLanguage) {
  const meta = FinanceEngine.getCategoryMeta(key, lang);
  return { key, icon: meta.icon, title: meta.title };
}

function txDto(tx: Transaction) {
  return {
    id: tx.id,
    date: tx.createdAt.toISOString(),
    amount: tx.amount,
    kind: tx.kind,
    direction: tx.direction,
    category: tx.kind === "cash_withdrawal" ? "cash" : tx.category,
    title: tx.itemName,
    card: tx.cardLabel,
    memberId: tx.memberId,
    source: tx.source,
    status: tx.status,
    isSalary: tx.isSalary,
    isHold: tx.isHold,
    obligationId: tx.obligationId,
    spending: spendingAmount(tx),
  };
}

function parseAmountCents(value: unknown): number {
  const cents = typeof value === "number" ? Math.round(value) : NaN;
  if (!Number.isInteger(cents) || cents <= 0 || cents > MAX_AMOUNT_CENTS) throw new ApiError(400, "bad_amount");
  return cents;
}

function parseId(value: string | undefined): number {
  const id = parseInt(value || "", 10);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(404, "not_found");
  return id;
}

export function createApiHandler(options: ApiOptions) {
  const { financeService: fs } = options;

  async function authenticate(req: http.IncomingMessage, url: URL): Promise<Omit<RequestContext, "body">> {
    const header = req.headers.authorization || "";
    const initData = header.startsWith("tma ") ? header.slice(4) : "";
    const validated = validateInitData(initData, options.botToken);
    if (!validated) throw new ApiError(401, "unauthorized");

    const memberId = String(validated.user.id);
    if (!(await isAllowedUser(memberId, options.access, fs))) throw new ApiError(403, "forbidden");

    const householdId = await fs.household.resolveHouseholdId(memberId);
    const profile = await fs.getProfile(householdId);
    return {
      memberId,
      householdId,
      lang: (profile?.language as SupportedLanguage) || languageFromTelegram(validated.user.language_code),
      currency: profile?.currency || "UAH",
      url,
    };
  }

  async function requireTx(ctx: RequestContext, id: number): Promise<Transaction> {
    const tx = await fs.getTransaction(id);
    if (!tx || tx.userId !== ctx.householdId) throw new ApiError(404, "not_found");
    return tx;
  }

  async function members(ctx: RequestContext) {
    const list = await fs.household.getMembers(ctx.householdId);
    return list.map((m, i) => ({
      id: m.userId,
      name: m.displayName,
      role: m.role,
      colorIndex: i % MEMBER_COLORS,
      isMe: m.userId === ctx.memberId,
    }));
  }

  // ===== Routes =====

  async function bootstrap(ctx: RequestContext) {
    const profile = await fs.getProfile(ctx.householdId);
    return {
      me: ctx.memberId,
      householdId: ctx.householdId,
      configured: Boolean(profile),
      lang: ctx.lang,
      currency: ctx.currency,
      members: await members(ctx),
      categories: [...PICKABLE_CATEGORIES, "cash", "income", "cashback", "savings"].map((c) =>
        categoryMeta(c, ctx.lang)
      ),
      pickableCategories: [...PICKABLE_CATEGORIES],
    };
  }

  async function summary(ctx: RequestContext) {
    const t = await fs.getFinancialTelemetry(ctx.householdId);
    if (!t) throw new ApiError(409, "not_configured");
    const recent = await fs.listTransactions(ctx.householdId, { limit: 6 });
    return {
      mode: t.budgetMode,
      today: {
        limit: t.dailySafeToSpend,
        spent: t.todaySpent,
        remaining: t.remainingToday,
        byMember: t.spentTodayByMember || {},
      },
      until: { date: t.nextPayday.toISOString(), days: t.daysUntilPayday, label: t.bank?.bindingLabel || null },
      week: { spent: t.weeklySpent, limit: t.weeklyLimit },
      period: {
        spent: t.totalSpentInPeriod,
        free: t.freeDisposableIncome,
        remaining: t.remainingFreeDisposable,
        shortfall: t.shortfall,
      },
      income: { monthly: t.monthlyIncome, extra: t.extraIncomesInPeriod, obligations: t.totalFixedObligations },
      bank: t.bank
        ? {
            onCards: t.bank.availableOnCards,
            reservedBills: t.bank.reservedObligations,
            savingsReserve: t.bank.savingsReserve,
            unallocatedCash: t.bank.unallocatedCash,
            salaryRecognized: t.bank.salaryRecognized,
            updatedAt: t.bank.dataUpdatedAt?.toISOString() ?? null,
            bills: t.bank.upcomingObligations.map((o) => ({ ...o, date: o.date.toISOString() })),
            incomes: t.bank.upcomingIncomes.map((o) => ({ ...o, date: o.date.toISOString() })),
          }
        : null,
      savings: { mode: t.savingsMode, buffer: t.savingsBufferCents, saved: t.totalSavedCapital },
      streak: t.streakCount,
      recent: recent.map(txDto),
    };
  }

  async function listTransactions(ctx: RequestContext) {
    const p = ctx.url.searchParams;
    const filter = p.get("filter");
    const items = await fs.listTransactions(ctx.householdId, {
      offset: parseInt(p.get("offset") || "0", 10) || 0,
      limit: parseInt(p.get("limit") || "40", 10) || 40,
      memberId: p.get("member") || null,
      filter: filter === "spending" || filter === "income" || filter === "other" ? filter : "all",
      query: p.get("q"),
      category: p.get("category"),
    });
    const obligations = await fs.getFixedObligations(ctx.householdId);
    return {
      items: items.map(txDto),
      obligations: obligations.map((o) => ({ id: o.id, name: o.name, amount: o.amount })),
    };
  }

  async function getTransaction(ctx: RequestContext, id: number) {
    const tx = await requireTx(ctx, id);
    const obligations = await fs.getFixedObligations(ctx.householdId);
    return {
      tx: txDto(tx),
      obligations: obligations.map((o) => ({ id: o.id, name: o.name, amount: o.amount })),
    };
  }

  /** Cash or off-card purchase typed in the app. A likely duplicate of a card payment needs `force`. */
  async function createTransaction(ctx: RequestContext) {
    const amount = parseAmountCents(ctx.body.amount);
    const title = String(ctx.body.title || "")
      .trim()
      .slice(0, 100);
    if (!title) throw new ApiError(400, "bad_title");
    const category = PICKABLE_CATEGORIES.includes(ctx.body.category) ? ctx.body.category : "general";

    if (!ctx.body.force) {
      const duplicate = await fs.findRecentCardPayment(ctx.householdId, amount);
      if (duplicate) throw new ApiError(409, "duplicate", { duplicate: txDto(duplicate) });
    }
    const pending = await fs.createPendingTransaction({
      userId: ctx.householdId,
      memberId: ctx.memberId,
      amountCents: amount,
      itemName: title,
      category,
    });
    const approved = await fs.approveTransaction(pending.id);
    return { tx: txDto(approved ?? pending) };
  }

  async function updateTransaction(ctx: RequestContext, id: number) {
    let tx = await requireTx(ctx, id);
    const body = ctx.body;
    let affected = 1;

    if (typeof body.category === "string") {
      if (!PICKABLE_CATEGORIES.includes(body.category)) throw new ApiError(400, "bad_category");
      if (tx.source === "monobank") {
        affected = await fs.bank.setCategory(tx, body.category);
      } else {
        await fs.updateTransactionCategory(tx.id, ctx.householdId, body.category);
      }
    }
    if (typeof body.kind === "string") {
      if (!SETTABLE_KINDS.includes(body.kind)) throw new ApiError(400, "bad_kind");
      await fs.bank.setKind(tx, body.kind);
    }
    if (typeof body.salary === "boolean") {
      tx = await requireTx(ctx, id);
      if (body.salary) {
        const all = await members(ctx);
        const name = all.find((m) => m.id === tx.memberId)?.name;
        const label = name ? t(ctx.lang, "salary_label_member", { name }) : t(ctx.lang, "salary_label_default");
        affected = await fs.bank.markSalary(tx, label);
      } else {
        await fs.bank.unmarkSalary(tx);
      }
    }
    let link: { becameVariable: boolean; alsoLinked: number } | null = null;
    if (body.obligationId === null) {
      await fs.bank.unlinkObligation(await requireTx(ctx, id));
    } else if (body.obligationId !== undefined) {
      tx = await requireTx(ctx, id);
      const linked = await fs.bank.linkObligation(tx, parseId(String(body.obligationId)), true);
      if (!linked) throw new ApiError(404, "not_found");
      link = { becameVariable: linked.becameVariable, alsoLinked: linked.alsoLinked };
    }
    return { tx: txDto(await requireTx(ctx, id)), affected, link };
  }

  async function deleteTransaction(ctx: RequestContext, id: number) {
    const tx = await requireTx(ctx, id);
    if (tx.source === "monobank") throw new ApiError(400, "bank_operation");
    const reverted = await fs.undoTransaction(tx.id, ctx.householdId);
    if (!reverted) throw new ApiError(400, "not_undoable");
    return { ok: true };
  }

  async function stats(ctx: RequestContext) {
    const profile = await fs.getProfile(ctx.householdId);
    if (!profile) throw new ApiError(409, "not_configured");
    const now = new Date();
    const currentStart = (await fs.getBudgetPeriodStart(ctx.householdId, now))!;
    const previousStart = (await fs.getBudgetPeriodStart(ctx.householdId, new Date(currentStart.getTime() - 1)))!;
    const which = ctx.url.searchParams.get("period") === "previous" ? "previous" : "current";
    const from = which === "current" ? currentStart : previousStart;
    const to = which === "current" ? now : new Date(currentStart.getTime() - 1);

    // The period before the shown one, for "vs last time" comparisons
    const beforeStart =
      which === "current"
        ? previousStart
        : (await fs.getBudgetPeriodStart(ctx.householdId, new Date(previousStart.getTime() - 1)))!;
    const current = await fs.getCategoryStatistics(ctx.householdId, from, to);
    const before = await fs.getCategoryStatistics(ctx.householdId, beforeStart, new Date(from.getTime() - 1));
    const prevByCategory = new Map(before.stats.map((s) => [s.category, s.amountCents]));

    // Everyday spending per local day (bills paid by card excluded: the daily limit does not cover them)
    const rows = await fs.getTransactionsBetween(ctx.householdId, from, to);
    const tz = profile.timezone || "Europe/Kyiv";
    const daily = new Map<string, number>();
    for (
      let d = startOfLocalDay(from, tz);
      d.getTime() <= to.getTime();
      d = startOfLocalDay(new Date(d.getTime() + 36 * 3600 * 1000), tz)
    ) {
      daily.set(fs.getTodayDateString(d, tz), 0);
    }
    for (const tx of rows) {
      const amount = discretionaryAmount(tx);
      if (amount === 0) continue;
      const key = fs.getTodayDateString(tx.createdAt, tz);
      daily.set(key, (daily.get(key) || 0) + amount);
    }

    const merchants = new Map<string, { title: string; amount: number; count: number }>();
    for (const tx of rows) {
      if (!isCounted(tx) || tx.kind !== "expense" || tx.obligationId) continue;
      const key = normalizeMerchant(tx.itemName);
      const entry = merchants.get(key) || { title: tx.itemName, amount: 0, count: 0 };
      entry.amount += tx.amount;
      entry.count += 1;
      merchants.set(key, entry);
    }

    const telemetry = which === "current" ? await fs.getFinancialTelemetry(ctx.householdId) : null;
    return {
      period: which,
      from: from.toISOString(),
      to: to.toISOString(),
      total: current.totalSpent,
      previousTotal: before.totalSpent,
      byMember: current.byMember,
      categories: current.stats.map((s) => ({
        ...categoryMeta(s.category, ctx.lang),
        amount: s.amountCents,
        share: s.percentage,
        count: s.count,
        previous: prevByCategory.get(s.category) || 0,
      })),
      daily: [...daily.entries()].map(([date, amount]) => ({ date, amount })),
      dailyLimit: telemetry?.dailySafeToSpend ?? null,
      topMerchants: [...merchants.values()].sort((a, b) => b.amount - a.amount).slice(0, 6),
      savedByDeclining: current.savedCapitalCents,
    };
  }

  async function plans(ctx: RequestContext) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const key = periodKey(now);
    const obligations = await fs.bank.getObligationsWithPayments(ctx.householdId);
    const accounts = await fs.getMonobankAccounts(ctx.householdId);
    const jars = accounts.filter((a) => a.isJar);
    const goals = await fs.getGoals(ctx.householdId);

    const bills = obligations
      .map((o) => {
        const thisMonth = dateInMonth(today.getFullYear(), today.getMonth(), o.dueDayOfMonth || 1);
        const paid =
          o.paidPeriods.has(key) ||
          (o.isVariable ? (o.paidAmounts.get(key) || 0) >= o.expectedAmount : (o.paidAmounts.get(key) || 0) > 0);
        const next = paid ? dateInMonth(today.getFullYear(), today.getMonth() + 1, o.dueDayOfMonth || 1) : thisMonth;
        return {
          id: o.id,
          name: o.name,
          amount: o.expectedAmount,
          typedAmount: o.amount,
          variable: o.isVariable,
          paidAmount: o.paidAmounts.get(key) || 0,
          learnedMerchants: o.patterns.length,
          category: o.category,
          dueDay: o.dueDayOfMonth,
          source: o.source,
          paidThisMonth: o.source === "credit_limit" ? null : paid,
          overdue:
            o.source !== "credit_limit" &&
            !paid &&
            !(o.paidAmounts.get(key) || 0) &&
            thisMonth.getTime() < today.getTime(),
          nextDate: next.toISOString(),
          totalBalance: o.totalBalance,
        };
      })
      .sort((a, b) => a.nextDate.localeCompare(b.nextDate));

    return {
      bills,
      goals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        target: g.targetAmount,
        current: g.currentAmount,
        jar: g.jarAccountRef ? (jars.find((j) => j.id === g.jarAccountRef)?.accountName ?? null) : null,
        jarId: g.jarAccountRef,
      })),
      jars: jars.map((j) => ({ id: j.id, name: j.accountName, balance: j.balance ?? 0, currencyCode: j.currencyCode })),
    };
  }

  async function settings(ctx: RequestContext) {
    const profile = await fs.getProfile(ctx.householdId);
    const accounts = await fs.getMonobankAccounts(ctx.householdId);
    const family = await fs.household.getMembers(ctx.householdId);
    return {
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.accountName,
        memberId: a.memberId,
        isJar: a.isJar,
        tracked: a.isTracked,
        balance: a.balance,
        creditLimit: a.creditLimit,
        currencyCode: a.currencyCode,
        lastSync: a.lastSyncTime,
        linked: Boolean(a.token),
      })),
      family: {
        isOwner: ctx.memberId === ctx.householdId,
        myAlerts: family.find((m) => m.userId === ctx.memberId)?.partnerAlerts ?? "large",
        members: await members(ctx),
      },
      savingsMode: profile?.savingsMode ?? "normal",
      customDailyLimit: profile?.customDailyLimit ?? null,
      digests: profile?.digestEnabled ?? true,
      timezone: profile?.timezone ?? "Europe/Kyiv",
    };
  }

  async function setAccountTracked(ctx: RequestContext, id: number) {
    if (typeof ctx.body.tracked !== "boolean") throw new ApiError(400, "bad_value");
    const ok = await fs.bank.setAccountTracked(id, ctx.householdId, ctx.body.tracked);
    if (!ok) throw new ApiError(404, "not_found");
    return { ok: true };
  }

  async function setAlerts(ctx: RequestContext) {
    const mode = ctx.body.mode;
    if (mode !== "all" && mode !== "large" && mode !== "off") throw new ApiError(400, "bad_value");
    await fs.household.setPartnerAlerts(ctx.memberId, mode);
    return { ok: true };
  }

  async function createInvite(ctx: RequestContext) {
    if (ctx.memberId !== ctx.householdId) throw new ApiError(403, "only_owner");
    const username = options.getBotUsername();
    if (!username) throw new ApiError(503, "bot_offline");
    const own = (await fs.household.getMembers(ctx.householdId)).find((m) => m.userId === ctx.memberId);
    const code = await fs.household.createInvite(ctx.householdId, ctx.memberId, own?.displayName);
    return { link: `https://t.me/${username}?start=join_${code}` };
  }

  async function markBillPaid(ctx: RequestContext, id: number) {
    const ok = await fs.bank.markObligationPaid(ctx.householdId, id);
    if (!ok) throw new ApiError(404, "not_found");
    return { ok: true };
  }

  async function updateBill(ctx: RequestContext, id: number) {
    const mode = ctx.body.amountMode;
    if (mode !== "fixed" && mode !== "variable") throw new ApiError(400, "bad_value");
    if (!(await fs.bank.setObligationAmountMode(ctx.householdId, id, mode))) throw new ApiError(404, "not_found");
    return { ok: true };
  }

  async function createGoal(ctx: RequestContext) {
    const name = String(ctx.body.name || "")
      .trim()
      .slice(0, 60);
    if (!name) throw new ApiError(400, "bad_name");
    const goal = await fs.createGoal({
      userId: ctx.householdId,
      name,
      targetAmountCents: parseAmountCents(ctx.body.target),
    });
    if (ctx.body.jarId) await fs.linkGoalToJar(goal.id, ctx.householdId, parseId(String(ctx.body.jarId)));
    return { id: goal.id };
  }

  async function updateGoal(ctx: RequestContext, id: number) {
    if (!(await fs.getGoal(id, ctx.householdId))) throw new ApiError(404, "not_found");
    if (ctx.body.jarId !== undefined) {
      const jarId = ctx.body.jarId === null ? null : parseId(String(ctx.body.jarId));
      if (!(await fs.linkGoalToJar(id, ctx.householdId, jarId))) throw new ApiError(400, "bad_jar");
    }
    if (ctx.body.deposit !== undefined) {
      await fs.depositToGoal(id, ctx.householdId, parseAmountCents(ctx.body.deposit));
    }
    return { ok: true };
  }

  async function deleteGoal(ctx: RequestContext, id: number) {
    if (!(await fs.deleteGoal(id, ctx.householdId))) throw new ApiError(404, "not_found");
    return { ok: true };
  }

  type Route = [string, RegExp, (ctx: RequestContext, match: RegExpMatchArray) => Promise<unknown>];
  const routes: Route[] = [
    ["GET", /^\/api\/bootstrap$/, (ctx) => bootstrap(ctx)],
    ["GET", /^\/api\/summary$/, (ctx) => summary(ctx)],
    ["GET", /^\/api\/transactions$/, (ctx) => listTransactions(ctx)],
    ["POST", /^\/api\/transactions$/, (ctx) => createTransaction(ctx)],
    ["GET", /^\/api\/transactions\/(\d+)$/, (ctx, m) => getTransaction(ctx, parseId(m[1]))],
    ["POST", /^\/api\/transactions\/(\d+)$/, (ctx, m) => updateTransaction(ctx, parseId(m[1]))],
    ["DELETE", /^\/api\/transactions\/(\d+)$/, (ctx, m) => deleteTransaction(ctx, parseId(m[1]))],
    ["GET", /^\/api\/stats$/, (ctx) => stats(ctx)],
    ["GET", /^\/api\/plans$/, (ctx) => plans(ctx)],
    ["POST", /^\/api\/bills\/(\d+)\/paid$/, (ctx, m) => markBillPaid(ctx, parseId(m[1]))],
    ["POST", /^\/api\/bills\/(\d+)$/, (ctx, m) => updateBill(ctx, parseId(m[1]))],
    ["POST", /^\/api\/goals$/, (ctx) => createGoal(ctx)],
    ["POST", /^\/api\/goals\/(\d+)$/, (ctx, m) => updateGoal(ctx, parseId(m[1]))],
    ["DELETE", /^\/api\/goals\/(\d+)$/, (ctx, m) => deleteGoal(ctx, parseId(m[1]))],
    ["GET", /^\/api\/settings$/, (ctx) => settings(ctx)],
    ["POST", /^\/api\/accounts\/(\d+)$/, (ctx, m) => setAccountTracked(ctx, parseId(m[1]))],
    ["POST", /^\/api\/family\/alerts$/, (ctx) => setAlerts(ctx)],
    ["POST", /^\/api\/family\/invite$/, (ctx) => createInvite(ctx)],
  ];

  /** Handles /api/* requests; returns false for any other path. */
  return async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith("/api/")) return false;
    try {
      const route = routes.find(([method, pattern]) => method === req.method && pattern.test(url.pathname));
      if (!route) throw new ApiError(404, "not_found");
      const ctx = { ...(await authenticate(req, url)), body: {} } as RequestContext;
      if (req.method === "POST") ctx.body = await readJson(req);
      const result = await route[2](ctx, url.pathname.match(route[1])!);
      send(res, 200, result);
    } catch (err) {
      if (err instanceof ApiError) {
        send(res, err.status, { error: err.code, ...err.extra });
      } else {
        console.error("Mini App API error:", err);
        send(res, 500, { error: "internal" });
      }
    }
    return true;
  };
}
