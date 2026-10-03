// Balance-based budget: how much the household can spend per day, computed from the real money
// on the cards, the bills that are still due and the salaries that are expected.
// Pure functions in integer cents; dates are local midnights (like FinanceEngine).
import { FinanceEngine } from "./finance.js";
import type { SavingsMode } from "./types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SalaryRecord {
  /** Groups payments of one employer / counterparty. */
  streamKey: string;
  label: string;
  amount: number;
  date: Date;
}

export interface IncomeStream {
  key: string;
  label: string;
  /** Day of month the money usually arrives. */
  typicalDay: number;
  /** Conservative expected amount: the smallest of the recent payments. */
  expectedAmount: number;
  lastReceived: Date;
}

export interface CashflowObligation {
  id: number;
  name: string;
  /** Expected monthly amount (learned from the payments for a variable bill). */
  amount: number;
  dueDayOfMonth: number;
  /** "YYYY-MM" keys of months marked as fully paid. */
  paidPeriods: Set<string>;
  /** Card payments linked to this bill, per "YYYY-MM". */
  paidAmounts?: Map<string, number>;
  /** Utilities and the like: paid in parts, only the unpaid rest is set aside. */
  variable?: boolean;
}

export interface CashflowEvent {
  date: Date;
  label: string;
  amount: number;
  obligationId?: number;
  overdue?: boolean;
}

export interface BalanceBudgetInput {
  today: Date;
  /** Own money on the tracked cards right now (credit limit excluded; negative when in debt). */
  availableNow: number;
  /** Today's spending, added back so the daily limit does not shrink while you spend. */
  spentToday: number;
  incomeStreams: IncomeStream[];
  /** Payday from the profile, used when no salary has been recognized yet. */
  fallbackPayday: { date: Date; label: string; amount: number };
  obligations: CashflowObligation[];
  /** Planned savings that have not been moved to a jar yet. */
  savingsReserve: number;
  savingsMode?: SavingsMode;
  customDailyLimit?: number | null;
}

export interface BalanceBudget {
  dailyLimit: number;
  /** Money for everyday spending until the binding date (before today's purchases). */
  freeUntilBinding: number;
  bindingDate: Date;
  bindingLabel: string;
  daysRemaining: number;
  savingsBufferCents: number;
  incomes: CashflowEvent[];
  obligations: CashflowEvent[];
  reservedObligations: number;
}

export function periodKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function dateInMonth(year: number, month: number, day: number): Date {
  const normalized = new Date(year, month, 1);
  const validDay = FinanceEngine.getValidDayOfMonth(normalized.getFullYear(), normalized.getMonth(), day);
  return new Date(normalized.getFullYear(), normalized.getMonth(), validDay);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round(
    (FinanceEngine.normalizeToMidnight(to).getTime() - FinanceEngine.normalizeToMidnight(from).getTime()) / DAY_MS
  );
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Distance between two days of month, treating the month as a circle (30 → 2 is 2 days). */
function dayDistance(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 31 - d);
}

/**
 * Turns recognized salary payments into income streams. One employer that pays twice a month
 * (advance + salary) becomes two streams with their own days and amounts.
 */
export function deriveIncomeStreams(records: SalaryRecord[], maxPerStream = 6): IncomeStream[] {
  const byKey = new Map<string, SalaryRecord[]>();
  for (const r of records) {
    const list = byKey.get(r.streamKey) || [];
    list.push(r);
    byKey.set(r.streamKey, list);
  }

  const streams: IncomeStream[] = [];
  for (const [key, list] of byKey) {
    const recent = [...list].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, maxPerStream);
    const clusters: SalaryRecord[][] = [];
    for (const r of recent) {
      const day = r.date.getDate();
      const cluster = clusters.find((c) => dayDistance(c[0].date.getDate(), day) <= 5);
      if (cluster) cluster.push(r);
      else clusters.push([r]);
    }
    clusters.forEach((cluster, index) => {
      streams.push({
        key: clusters.length > 1 ? `${key}#${index}` : key,
        label: cluster[0].label,
        typicalDay: median(cluster.map((r) => r.date.getDate())),
        expectedAmount: Math.min(...cluster.slice(0, 3).map((r) => r.amount)),
        lastReceived: cluster[0].date,
      });
    });
  }
  return streams;
}

/**
 * Next date this stream is expected. A salary that is a few days late is still expected
 * tomorrow; one that is badly late is not counted on until the following month.
 */
export function nextExpectedDate(stream: IncomeStream, today: Date, graceDays = 3): Date {
  const todayMidnight = FinanceEngine.normalizeToMidnight(today);
  const last = stream.lastReceived;
  let candidate = dateInMonth(last.getFullYear(), last.getMonth() + 1, stream.typicalDay);
  // Paid early (e.g. on the 28th for the 1st): the next one is still a month after the typical day
  if (daysBetween(last, candidate) < 15) {
    candidate = dateInMonth(last.getFullYear(), last.getMonth() + 2, stream.typicalDay);
  }
  while (daysBetween(todayMidnight, candidate) <= 0) {
    const overdue = -daysBetween(todayMidnight, candidate);
    if (overdue <= graceDays) {
      return new Date(todayMidnight.getTime() + DAY_MS);
    }
    candidate = dateInMonth(candidate.getFullYear(), candidate.getMonth() + 1, stream.typicalDay);
  }
  return candidate;
}

/** Unpaid obligation due dates from today up to the horizon (an unpaid overdue bill is due today). */
export function upcomingObligationEvents(
  obligations: CashflowObligation[],
  today: Date,
  horizon: Date
): CashflowEvent[] {
  const todayMidnight = FinanceEngine.normalizeToMidnight(today);
  const events: CashflowEvent[] = [];
  for (const o of obligations) {
    if (o.amount <= 0) continue;
    for (let offset = 0; offset <= 2; offset++) {
      const due = dateInMonth(todayMidnight.getFullYear(), todayMidnight.getMonth() + offset, o.dueDayOfMonth || 1);
      if (due.getTime() >= horizon.getTime()) break;
      const key = periodKey(due);
      if (o.paidPeriods.has(key)) continue;
      const paid = o.paidAmounts?.get(key) || 0;
      // A fixed bill is paid by one payment; a variable one only once the expected amount is reached
      const amount = o.variable ? o.amount - paid : paid > 0 ? 0 : o.amount;
      if (amount <= 0) continue;
      const late = due.getTime() < todayMidnight.getTime();
      events.push({
        date: late ? todayMidnight : due,
        label: o.name,
        amount,
        obligationId: o.id,
        // Partly paid utilities are not "missing", just not finished
        overdue: late && paid === 0,
      });
    }
  }
  return events.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/**
 * Daily limit = the strictest of the checkpoints "money must last until the next income":
 *   for every expected income date E:  (money now + incomes before E − bills before E − savings) / days until E
 * With one salary this is the classic "balance / days until payday"; with two partners paid on
 * different days it makes sure the smaller salary does not let you spend the bigger one too early.
 */
export function computeBalanceBudget(input: BalanceBudgetInput): BalanceBudget {
  const today = FinanceEngine.normalizeToMidnight(input.today);

  // Expected incomes up to the moment every income stream has paid once more.
  // Looking further would spread next month's salary over this month.
  const firsts: CashflowEvent[] = [];
  const seconds: CashflowEvent[] = [];
  for (const stream of input.incomeStreams) {
    const first = nextExpectedDate(stream, today);
    const second = dateInMonth(first.getFullYear(), first.getMonth() + 1, stream.typicalDay);
    firsts.push({ date: first, label: stream.label, amount: stream.expectedAmount });
    seconds.push({ date: second, label: stream.label, amount: stream.expectedAmount });
  }
  if (firsts.length === 0) {
    const fb = input.fallbackPayday;
    firsts.push({ date: FinanceEngine.normalizeToMidnight(fb.date), label: fb.label, amount: fb.amount });
  }
  const horizon = Math.max(today.getTime() + DAY_MS, ...firsts.map((e) => e.date.getTime()));
  const incomes = [...firsts, ...seconds]
    .filter((e) => daysBetween(today, e.date) >= 1 && e.date.getTime() <= horizon)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const lastCheckpoint = incomes[incomes.length - 1]?.date ?? new Date(today.getTime() + 30 * DAY_MS);
  const obligations = upcomingObligationEvents(input.obligations, today, lastCheckpoint);

  const startOfDayMoney = input.availableNow + input.spentToday - input.savingsReserve;

  let best: { limit: number; free: number; date: Date; label: string; days: number } | null = null;
  const checkpoints = incomes.length > 0 ? incomes : [{ date: lastCheckpoint, label: "", amount: 0 }];
  for (const checkpoint of checkpoints) {
    const days = Math.max(1, daysBetween(today, checkpoint.date));
    const incomesBefore = incomes
      .filter((e) => e.date.getTime() < checkpoint.date.getTime())
      .reduce((sum, e) => sum + e.amount, 0);
    const billsBefore = obligations
      .filter((e) => e.date.getTime() < checkpoint.date.getTime())
      .reduce((sum, e) => sum + e.amount, 0);
    const free = startOfDayMoney + incomesBefore - billsBefore;
    const limit = free / days;
    if (!best || limit < best.limit) {
      best = { limit, free, date: checkpoint.date, label: checkpoint.label, days };
    }
  }

  const binding = best!;
  const reservedObligations = obligations
    .filter((e) => e.date.getTime() < binding.date.getTime())
    .reduce((sum, e) => sum + e.amount, 0);

  const { dailyLimit, savingsBufferCents } = FinanceEngine.calculateDailyBudgetAndBuffer({
    freeDisposableTotal: Math.max(0, binding.free),
    remainingFreeDisposable: Math.max(0, binding.free),
    daysRemaining: binding.days,
    savingsMode: input.savingsMode,
    customDailyLimitCents: input.customDailyLimit,
  });

  return {
    dailyLimit,
    freeUntilBinding: binding.free,
    bindingDate: binding.date,
    bindingLabel: binding.label,
    daysRemaining: binding.days,
    savingsBufferCents,
    incomes,
    obligations,
    reservedObligations,
  };
}
