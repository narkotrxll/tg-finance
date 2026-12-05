/**
 * What the Analytics and Plans screens show, computed once for every client: the Mini App API and
 * the desktop app. Amounts are integer cents; category titles are left to the caller's language.
 */
import { normalizeMerchant } from "../services/bank_classifier.js";
import { dateInMonth, periodKey } from "./cashflow.js";
import type { Transaction } from "../db/schema.js";
import { categoryShares, discretionaryAmount, isCounted, spendingByCategory, sumSpending } from "./ledger.js";
import type { FinanceService } from "./service.js";
import { startOfLocalDay } from "./time.js";

export type ReportPeriod = "current" | "previous";
/** What Analytics can show: a period between paydays, a calendar stretch or any two dates. */
export const REPORT_PRESETS = ["current", "previous", "thisMonth", "lastMonth", "last3Months", "thisYear"] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];
export interface ReportRange {
  from: Date;
  to: Date;
}

export interface SpendingReport {
  period: ReportPreset | "custom";
  from: Date;
  to: Date;
  /** "month" for long stretches: `daily` then holds one entry per month (yyyy-mm). */
  step: "day" | "month";
  total: number;
  /** What the period before this one spent over as many days, for "vs last time". */
  previousTotal: number;
  /** The stretch `previousTotal` and each category's `previous` cover. */
  before: ReportRange;
  byMember: Record<string, number>;
  /** Biggest first; `previous` is the same stretch of the period before, like `previousTotal`. */
  categories: {
    category: string;
    amount: number;
    share: number;
    count: number;
    previous: number;
    /** The category's limit, shown only for the current period between paydays. */
    limit: number | null;
  }[];
  /** Everyday spending per local day (yyyy-mm-dd), bills excluded: the daily limit does not cover them. */
  daily: { date: string; amount: number }[];
  /** Today's safe daily limit; only for the current period. */
  dailyLimit: number | null;
  topMerchants: { title: string; amount: number; count: number }[];
  /** Impulse purchases the household decided against. */
  savedByDeclining: number;
}

export interface BillPlan {
  id: number;
  name: string;
  /** What this month is expected to cost; for a variable bill, the average of recent months. */
  amount: number;
  typedAmount: number;
  variable: boolean;
  paidAmount: number;
  learnedMerchants: number;
  category: string;
  dueDay: number | null;
  source: string;
  /** null for a credit limit, which has no monthly payment of its own. */
  paidThisMonth: boolean | null;
  overdue: boolean;
  nextDate: Date;
  totalBalance: number | null;
}

export interface PlansReport {
  bills: BillPlan[];
  goals: { id: number; name: string; target: number; current: number; jar: string | null; jarId: number | null }[];
  jars: { id: number; name: string; balance: number; currencyCode: number }[];
}

const TOP_MERCHANTS = 6;
const DAY_STEP_MS = 36 * 3600 * 1000;
/** Longer stretches are drawn by month: a year of daily bars says nothing. */
const MAX_DAILY_DAYS = 62;

/**
 * The dates a preset covers, and the stretch it is compared with: the period before it, or for a
 * period still running, the same number of days of the one before (not the whole of it).
 */
export async function reportRange(
  fs: FinanceService,
  householdId: string,
  period: ReportPreset | ReportRange,
  now = new Date()
): Promise<{ range: ReportRange; before: ReportRange }> {
  const sameStretchBefore = (from: Date, to: Date, beforeStart: Date): ReportRange => ({
    from: beforeStart,
    to: new Date(Math.min(from.getTime() - 1, beforeStart.getTime() + (to.getTime() - from.getTime()))),
  });
  const profile = await fs.getProfile(householdId);
  const tz = profile?.timezone || "Europe/Kyiv";
  const [year, month] = fs.getTodayDateString(now, tz).split("-").map(Number);
  const monthStart = (y: number, m: number) => startOfLocalDay(new Date(Date.UTC(y, m - 1, 1, 12)), tz);
  const shift = (y: number, m: number, by: number) => {
    const index = y * 12 + (m - 1) + by;
    return [Math.floor(index / 12), (index % 12) + 1] as const;
  };
  if (typeof period === "object") {
    // Chosen dates are compared like the presets they look like, so "1–5 December" and "This month"
    // on 5 December give the same answer: from the 1st, with the same days of the month(s) before;
    // from a payday, with the same stretch of the period before; otherwise with the days just before.
    const [fromYear, fromMonth, fromDay] = fs.getTodayDateString(period.from, tz).split("-").map(Number);
    if (fromDay === 1) {
      const [toYear, toMonth] = fs.getTodayDateString(period.to, tz).split("-").map(Number);
      const months = toYear * 12 + toMonth - (fromYear * 12 + fromMonth) + 1;
      const [by, bm] = shift(fromYear, fromMonth, -months);
      const [ny, nm] = shift(toYear, toMonth, 1);
      // Whole months are compared with whole months, like "Last month".
      const before =
        period.to.getTime() + 1 === monthStart(ny, nm).getTime()
          ? { from: monthStart(by, bm), to: new Date(period.from.getTime() - 1) }
          : sameStretchBefore(period.from, period.to, monthStart(by, bm));
      return { range: period, before };
    }
    const periodStart = await fs.getBudgetPeriodStart(householdId, period.from);
    if (periodStart && periodStart.getTime() === period.from.getTime()) {
      const beforeStart = await fs.getBudgetPeriodStart(householdId, new Date(periodStart.getTime() - 1));
      if (beforeStart) return { range: period, before: sameStretchBefore(period.from, period.to, beforeStart) };
    }
    const length = period.to.getTime() - period.from.getTime();
    return {
      range: period,
      before: { from: new Date(period.from.getTime() - length - 1), to: new Date(period.from.getTime() - 1) },
    };
  }
  if (period === "current" || period === "previous") {
    const currentStart = (await fs.getBudgetPeriodStart(householdId, now))!;
    const previousStart = (await fs.getBudgetPeriodStart(householdId, new Date(currentStart.getTime() - 1)))!;
    if (period === "current") {
      return { range: { from: currentStart, to: now }, before: sameStretchBefore(currentStart, now, previousStart) };
    }
    const to = new Date(currentStart.getTime() - 1);
    const beforeStart = (await fs.getBudgetPeriodStart(householdId, new Date(previousStart.getTime() - 1)))!;
    return { range: { from: previousStart, to }, before: sameStretchBefore(previousStart, to, beforeStart) };
  }
  if (period === "lastMonth") {
    const [py, pm] = shift(year, month, -1);
    const [by, bm] = shift(year, month, -2);
    const from = monthStart(py, pm);
    const to = new Date(monthStart(year, month).getTime() - 1);
    return { range: { from, to }, before: { from: monthStart(by, bm), to: new Date(from.getTime() - 1) } };
  }
  const months = period === "thisMonth" ? 0 : period === "last3Months" ? 2 : month - 1;
  const [fy, fm] = shift(year, month, -months);
  const from = monthStart(fy, fm);
  const [by, bm] = period === "thisYear" ? ([year - 1, 1] as const) : shift(fy, fm, -(months + 1));
  return { range: { from, to: now }, before: sameStretchBefore(from, now, monthStart(by, bm)) };
}

/** Returns null while the household has no budget yet. */
export async function spendingReport(
  fs: FinanceService,
  householdId: string,
  period: ReportPreset | ReportRange,
  now = new Date()
): Promise<SpendingReport | null> {
  const profile = await fs.getProfile(householdId);
  if (!profile) return null;
  const { range, before: beforeRange } = await reportRange(fs, householdId, period, now);
  const { from, to } = range;
  const current = await fs.getCategoryStatistics(householdId, from, to);
  const before = await fs.getCategoryStatistics(householdId, beforeRange.from, beforeRange.to);
  const prevByCategory = new Map(before.stats.map((s) => [s.category, s.amountCents]));

  const rows = await fs.getTransactionsBetween(householdId, from, to);
  const tz = profile.timezone || "Europe/Kyiv";
  const step = to.getTime() - from.getTime() > MAX_DAILY_DAYS * 24 * 3600 * 1000 ? "month" : "day";
  const bucket = (date: Date) => fs.getTodayDateString(date, tz).slice(0, step === "month" ? 7 : 10);
  const daily = new Map<string, number>();
  for (
    let d = startOfLocalDay(from, tz);
    d.getTime() <= to.getTime();
    d = startOfLocalDay(new Date(d.getTime() + DAY_STEP_MS), tz)
  ) {
    daily.set(bucket(d), 0);
  }
  for (const tx of rows) {
    const amount = discretionaryAmount(tx);
    if (amount === 0) continue;
    const key = bucket(tx.createdAt);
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

  const isCurrent = period === "current";
  const telemetry = isCurrent ? await fs.getFinancialTelemetry(householdId) : null;
  // Limits are set per period between paydays, so only that period is measured against them.
  const limits = isCurrent ? await fs.getCategoryLimits(householdId) : new Map<string, number>();
  const categories = current.stats.map((s) => ({
    category: s.category,
    amount: s.amountCents,
    share: s.percentage,
    count: s.count,
    previous: prevByCategory.get(s.category) || 0,
    limit: limits.get(s.category) ?? null,
  }));
  for (const [category, limit] of limits) {
    if (categories.some((c) => c.category === category)) continue;
    categories.push({ category, amount: 0, share: 0, count: 0, previous: prevByCategory.get(category) || 0, limit });
  }
  return {
    period: typeof period === "object" ? "custom" : period,
    from,
    to,
    step,
    total: current.totalSpent,
    previousTotal: before.totalSpent,
    before: beforeRange,
    byMember: current.byMember,
    categories,
    daily: [...daily.entries()].map(([date, amount]) => ({ date, amount })),
    dailyLimit: telemetry?.dailySafeToSpend ?? null,
    topMerchants: [...merchants.values()].sort((a, b) => b.amount - a.amount).slice(0, TOP_MERCHANTS),
    savedByDeclining: current.savedCapitalCents,
  };
}

/** Monthly bills with this month's payment state (soonest first), savings goals and jars. */
export async function plansReport(fs: FinanceService, householdId: string, now = new Date()): Promise<PlansReport> {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const key = periodKey(now);
  const obligations = await fs.bank.getObligationsWithPayments(householdId);
  const accounts = await fs.getMonobankAccounts(householdId);
  const jars = accounts.filter((a) => a.isJar);
  const goals = await fs.getGoals(householdId);

  const bills = obligations
    .map((o): BillPlan => {
      const thisMonth = dateInMonth(today.getFullYear(), today.getMonth(), o.dueDayOfMonth || 1);
      const paidAmount = o.paidAmounts.get(key) || 0;
      const paid = o.paidPeriods.has(key) || (o.isVariable ? paidAmount >= o.expectedAmount : paidAmount > 0);
      const next = paid ? dateInMonth(today.getFullYear(), today.getMonth() + 1, o.dueDayOfMonth || 1) : thisMonth;
      return {
        id: o.id,
        name: o.name,
        amount: o.expectedAmount,
        typedAmount: o.amount,
        variable: o.isVariable,
        paidAmount,
        learnedMerchants: o.patterns.length,
        category: o.category,
        dueDay: o.dueDayOfMonth,
        source: o.source,
        paidThisMonth: o.source === "credit_limit" ? null : paid,
        overdue: o.source !== "credit_limit" && !paid && !paidAmount && thisMonth.getTime() < today.getTime(),
        nextDate: next,
        totalBalance: o.totalBalance,
      };
    })
    .sort((a, b) => a.nextDate.getTime() - b.nextDate.getTime());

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

export interface CategoryReport {
  category: string;
  from: Date;
  to: Date;
  amount: number;
  /** The same stretch before, as in the spending report. */
  previous: number;
  /** The stretch `previous` covers. */
  before: ReportRange;
  /** Whole percent of all spending in the stretch. */
  share: number;
  /** Only for the current period between paydays, like in the spending report. */
  limit: number | null;
  /** Where the current period ends up at this pace; null for any other stretch. */
  projected: number | null;
  /** The last periods between paydays, oldest first, the current one last. */
  history: { from: Date; to: Date; amount: number }[];
  merchants: { title: string; amount: number; count: number }[];
  /** Purchases and refunds of the category, newest first; amount is what it added. */
  operations: { tx: Transaction; amount: number }[];
}

const HISTORY_PERIODS = 6;

/** One category up close: its operations, merchants and the last periods. Null without a budget. */
export async function categoryReport(
  fs: FinanceService,
  householdId: string,
  category: string,
  period: ReportPreset | ReportRange,
  now = new Date()
): Promise<CategoryReport | null> {
  const profile = await fs.getProfile(householdId);
  if (!profile) return null;
  const { range, before } = await reportRange(fs, householdId, period, now);
  const inCategory = (txs: Transaction[]) =>
    txs.flatMap((tx) => {
      const amount = categoryShares(tx)
        .filter(([c]) => c === category)
        .reduce((sum, [, a]) => sum + a, 0);
      return amount !== 0 ? [{ tx, amount }] : [];
    });
  const total = (entries: { amount: number }[]) =>
    Math.max(
      0,
      entries.reduce((sum, e) => sum + e.amount, 0)
    );

  const rows = await fs.getTransactionsBetween(householdId, range.from, range.to);
  const operations = inCategory(rows).sort((a, b) => b.tx.createdAt.getTime() - a.tx.createdAt.getTime());
  const amount = total(operations);
  const all = sumSpending(rows, false);
  const previous = total(inCategory(await fs.getTransactionsBetween(householdId, before.from, before.to)));

  const merchants = new Map<string, { title: string; amount: number; count: number }>();
  for (const { tx, amount: added } of operations) {
    const key = normalizeMerchant(tx.itemName);
    const entry = merchants.get(key) || { title: tx.itemName, amount: 0, count: 0 };
    entry.amount += added;
    if (added > 0) entry.count += 1;
    merchants.set(key, entry);
  }

  // Periods between paydays, walking back from today's.
  const history: CategoryReport["history"] = [];
  let periodEnd = now;
  for (let i = 0; i < HISTORY_PERIODS; i++) {
    const start = await fs.getBudgetPeriodStart(householdId, periodEnd);
    if (!start) break;
    const txs = await fs.getTransactionsBetween(householdId, start, periodEnd);
    history.unshift({ from: start, to: periodEnd, amount: total(inCategory(txs)) });
    periodEnd = new Date(start.getTime() - 1);
  }

  const isCurrent = period === "current";
  const limit = isCurrent ? ((await fs.getCategoryLimits(householdId)).get(category) ?? null) : null;
  let projected: number | null = null;
  if (isCurrent) {
    const telemetry = await fs.getFinancialTelemetry(householdId, now);
    const elapsed = now.getTime() - range.from.getTime();
    const length = (telemetry?.nextPayday ?? now).getTime() - range.from.getTime();
    projected = elapsed > 0 && length > elapsed ? Math.round((amount * length) / elapsed) : amount;
  }

  return {
    category,
    from: range.from,
    to: range.to,
    amount,
    previous,
    before,
    share: all > 0 ? Math.round((amount / all) * 100) : 0,
    limit,
    projected,
    history,
    merchants: [...merchants.values()].filter((m) => m.amount > 0).sort((a, b) => b.amount - a.amount),
    operations,
  };
}

/** A category's spending against its limit in the current period; null when it has no limit. */
export async function categoryLimitState(
  fs: FinanceService,
  householdId: string,
  category: string,
  now = new Date()
): Promise<{ spent: number; limit: number } | null> {
  const limit = (await fs.getCategoryLimits(householdId)).get(category);
  if (!limit) return null;
  const from = await fs.getBudgetPeriodStart(householdId, now);
  if (!from) return null;
  const totals = spendingByCategory(await fs.getTransactionsBetween(householdId, from, now));
  return { spent: totals.get(category) ?? 0, limit };
}

/**
 * What each member spent outside the bills, by member id. Operations from before the household
 * had members carry no member and are the owner's.
 */
export function spendingByMember(
  txs: Transaction[],
  householdId: string
): Map<string, { spent: number; count: number }> {
  const totals = new Map<string, { spent: number; count: number }>();
  for (const tx of txs) {
    const amount = discretionaryAmount(tx);
    if (amount === 0) continue;
    const key = tx.memberId || householdId;
    const entry = totals.get(key) || { spent: 0, count: 0 };
    entry.spent += amount;
    if (tx.kind === "expense" || tx.kind === "cash_withdrawal") entry.count += 1;
    totals.set(key, entry);
  }
  return totals;
}

/** A member's spending this period against their own limit; null when they have none. */
export async function memberLimitState(
  fs: FinanceService,
  householdId: string,
  memberId: string,
  now = new Date()
): Promise<{ name: string | null; spent: number; limit: number } | null> {
  const member = (await fs.household.getMembers(householdId)).find((m) => m.userId === memberId);
  if (!member?.spendingLimit) return null;
  const from = await fs.getBudgetPeriodStart(householdId, now);
  if (!from) return null;
  const totals = spendingByMember(await fs.getTransactionsBetween(householdId, from, now), householdId);
  return { name: member.displayName, spent: totals.get(memberId)?.spent ?? 0, limit: member.spendingLimit };
}
