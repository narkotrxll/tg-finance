/**
 * Desktop notifications for new card operations.
 *
 * It looks at what reached the database, not at who synced it, so a payment shows up the same
 * whether the app or the bot fetched it from Monobank. Only fresh operations count: the month of
 * history a newly linked card brings stays quiet, and a burst becomes one notification.
 */
import { and, desc, eq, gt } from "drizzle-orm";
import { transactions, type Transaction } from "@bublik/core/db/schema.js";
import type { DatabaseInstance } from "@bublik/core/db/types.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { isCounted } from "@bublik/core/engine/ledger.js";
import { categoryLimitState, memberLimitState } from "@bublik/core/engine/reports.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import type { Language, Settings } from "@shared/domain";
import { formatMoney } from "@shared/money";
import { buildBudgetSummary } from "./budget";
import { payersOf } from "./operations";
import { MAIN_TEXTS } from "./texts";

/** An operation older than this when it reaches the database is history, not news. */
const FRESH_MS = 60 * 60 * 1000;
/** More new operations than this at once become a single notification. */
const MAX_SEPARATE = 3;

export interface Notice {
  title: string;
  body: string;
}

const SPENDING_KINDS = new Set(["expense", "cash_withdrawal"]);
const INCOME_KINDS = new Set(["income", "refund"]);

/** The newest operation id: where watching starts, so nothing already there is announced. */
export async function lastOperationId(db: DatabaseInstance): Promise<number> {
  const [row] = await db.select({ id: transactions.id }).from(transactions).orderBy(desc(transactions.id)).limit(1);
  return row?.id ?? 0;
}

/**
 * Notices for card operations stored after `sinceId`, and the id to continue from.
 * `prefs` says which kinds the person wants to hear about.
 */
export async function newOperationNotices(
  finance: FinanceService,
  db: DatabaseInstance,
  sinceId: number,
  prefs: Pick<Settings, "notifySpending" | "notifyIncome">,
  language: Language,
  now: Date = new Date()
): Promise<{ lastId: number; notices: Notice[] }> {
  const rows = await db
    .select()
    .from(transactions)
    .where(and(gt(transactions.id, sinceId), eq(transactions.source, "monobank")))
    .orderBy(transactions.id);
  const lastId = rows.reduce((max, tx) => Math.max(max, tx.id), sinceId);
  const profile = await finance.getBudgetProfile();
  if (!profile) return { lastId, notices: [] };

  const wanted = (tx: Transaction) =>
    tx.userId === profile.userId &&
    isCounted(tx) &&
    now.getTime() - tx.createdAt.getTime() < FRESH_MS &&
    ((prefs.notifySpending && SPENDING_KINDS.has(tx.kind)) || (prefs.notifyIncome && INCOME_KINDS.has(tx.kind)));
  const fresh = rows.filter(wanted);
  if (fresh.length === 0) return { lastId, notices: [] };

  const texts = MAIN_TEXTS[language];
  if (fresh.length > MAX_SEPARATE)
    return { lastId, notices: [{ title: texts.many(fresh.length), body: texts.manyBody }] };

  const currency = profile.currency || "UAH";
  const money = (cents: number) => formatMoney(cents, currency, language);
  const summary = await buildBudgetSummary(finance, language, now);
  const today = summary
    ? summary.today.remaining >= 0
      ? texts.canSpend(formatMoney(summary.today.remaining, currency, language, true))
      : texts.over(formatMoney(-summary.today.remaining, currency, language, true))
    : null;

  const payers = await payersOf(finance, profile.userId);
  const notices: Notice[] = [];
  for (const tx of fresh) {
    const payerId = tx.memberId || profile.userId;
    // In a shared budget, who paid comes first.
    const payer = payers ? (payers.names.get(payerId) ?? null) : null;
    const name = tx.counterName || tx.itemName;
    if (INCOME_KINDS.has(tx.kind)) {
      notices.push({
        title: `+${money(tx.amount)} · ${name}`,
        body: [payer, texts.income, tx.cardLabel].filter(Boolean).join(" · "),
      });
      continue;
    }
    const category = tx.kind === "cash_withdrawal" ? "cash" : tx.category || "general";
    const categoryTitle = FinanceEngine.getCategoryMeta(category, language as SupportedLanguage).title;
    const limit = await categoryLimitState(finance, profile.userId, category, now);
    let body = [payer, categoryTitle, today].filter(Boolean).join(" · ");
    const short = (cents: number) => formatMoney(cents, currency, language, true);
    // Close to a category's limit, or over it: say so on its own line. The same for the payer's own limit.
    if (limit && limit.spent >= limit.limit * 0.8) {
      body += `\n${texts.categoryLimit(categoryTitle, short(limit.spent), short(limit.limit))}`;
    }
    const own = payers ? await memberLimitState(finance, profile.userId, payerId, now) : null;
    if (own && own.spent >= own.limit * 0.8) {
      body += `\n${texts.memberLimit(own.name, short(own.spent), short(own.limit))}`;
    }
    notices.push({ title: `−${money(tx.amount)} · ${name}`, body });
  }
  return { lastId, notices };
}
