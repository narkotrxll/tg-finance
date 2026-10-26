/**
 * What the Analytics and Plans screens show, computed once for every client: the Mini App API and
 * the desktop app. Amounts are integer cents; category titles are left to the caller's language.
 */
import { normalizeMerchant } from "../services/bank_classifier.js";
import { dateInMonth, periodKey } from "./cashflow.js";
import { discretionaryAmount, isCounted } from "./ledger.js";
import type { FinanceService } from "./service.js";
import { startOfLocalDay } from "./time.js";

export type ReportPeriod = "current" | "previous";

export interface SpendingReport {
  period: ReportPeriod;
  from: Date;
  to: Date;
  total: number;
  /** What the period before this one spent over as many days, for "vs last time". */
  previousTotal: number;
  byMember: Record<string, number>;
  /** Biggest first; `previous` is the same stretch of the period before, like `previousTotal`. */
  categories: { category: string; amount: number; share: number; count: number; previous: number }[];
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

/** Returns null while the household has no budget yet. */
export async function spendingReport(
  fs: FinanceService,
  householdId: string,
  period: ReportPeriod,
  now = new Date()
): Promise<SpendingReport | null> {
  const profile = await fs.getProfile(householdId);
  if (!profile) return null;
  const currentStart = (await fs.getBudgetPeriodStart(householdId, now))!;
  const previousStart = (await fs.getBudgetPeriodStart(householdId, new Date(currentStart.getTime() - 1)))!;
  const from = period === "current" ? currentStart : previousStart;
  const to = period === "current" ? now : new Date(currentStart.getTime() - 1);

  // The period before the shown one, for "vs last time" comparisons. A period still running is
  // compared with the same stretch of days of the one before, not with the whole of it.
  const beforeStart =
    period === "current"
      ? previousStart
      : (await fs.getBudgetPeriodStart(householdId, new Date(previousStart.getTime() - 1)))!;
  const beforeEnd = new Date(Math.min(from.getTime() - 1, beforeStart.getTime() + (to.getTime() - from.getTime())));
  const current = await fs.getCategoryStatistics(householdId, from, to);
  const before = await fs.getCategoryStatistics(householdId, beforeStart, beforeEnd);
  const prevByCategory = new Map(before.stats.map((s) => [s.category, s.amountCents]));

  const rows = await fs.getTransactionsBetween(householdId, from, to);
  const tz = profile.timezone || "Europe/Kyiv";
  const daily = new Map<string, number>();
  for (
    let d = startOfLocalDay(from, tz);
    d.getTime() <= to.getTime();
    d = startOfLocalDay(new Date(d.getTime() + DAY_STEP_MS), tz)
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

  const telemetry = period === "current" ? await fs.getFinancialTelemetry(householdId) : null;
  return {
    period,
    from,
    to,
    total: current.totalSpent,
    previousTotal: before.totalSpent,
    byMember: current.byMember,
    categories: current.stats.map((s) => ({
      category: s.category,
      amount: s.amountCents,
      share: s.percentage,
      count: s.count,
      previous: prevByCategory.get(s.category) || 0,
    })),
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
