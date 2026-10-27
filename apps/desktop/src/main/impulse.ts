/**
 * Purchases over what is left for today, as the bot's impulse check: the person sees what it
 * does to the days until payday, then buys anyway, thinks it over, or skips it (counted as kept).
 * A purchase being thought over waits as "pending_approval", the same state the bot uses, so a
 * decision in either program settles it.
 */
import type { Transaction } from "@bublik/core/db/schema.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import type { ImpulseCheck, Language, PendingPurchase } from "@shared/domain";
import { AppException } from "@shared/errors";
import { formatMoney } from "@shared/money";
import type { Notice } from "./notifier";
import { MAIN_TEXTS } from "./texts";

/** How long to think a purchase over before the reminder. */
export const THINK_MS = 15 * 60 * 1000;
/** A purchase left undecided this long is no longer shown. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
/** A reminder missed by more than this (the app was closed) is not sent late. */
const REMIND_WITHIN_MS = 60 * 60 * 1000;

/** The check for a purchase, or null when it fits in what is left for today. */
export async function impulseCheck(
  finance: FinanceService,
  userId: string,
  amountCents: number,
  now: Date = new Date()
): Promise<ImpulseCheck | null> {
  const result = await finance.evaluateUserExpense(userId, amountCents, now);
  if (!result || result.evaluation.isSafe) return null;
  const { evaluation } = result;
  return {
    amount: evaluation.purchaseAmount,
    remainingToday: evaluation.remainingToday,
    over: evaluation.deficitDelta,
    newDaily: evaluation.newDsts,
    dailyCut: evaluation.dailyCut,
    days: evaluation.subsequentDays,
  };
}

const pendingRows = (finance: FinanceService, userId: string, now: Date) =>
  finance.getPendingPurchases(userId, new Date(now.getTime() - KEEP_MS));

export function toPendingPurchase(tx: Transaction, language: Language): PendingPurchase {
  const meta = FinanceEngine.getCategoryMeta(tx.category, language as SupportedLanguage);
  return {
    id: tx.id,
    title: tx.itemName,
    amount: tx.amount,
    category: tx.category,
    categoryTitle: meta.title,
    date: tx.createdAt.toISOString(),
    decideAt: new Date(tx.createdAt.getTime() + THINK_MS).toISOString(),
  };
}

export async function pendingPurchases(
  finance: FinanceService,
  userId: string,
  language: Language,
  now: Date = new Date()
): Promise<PendingPurchase[]> {
  return (await pendingRows(finance, userId, now)).map((tx) => toPendingPurchase(tx, language));
}

/** Buys a purchase that was being thought over, or skips it. */
export async function decidePurchase(finance: FinanceService, id: number, decision: "buy" | "skip"): Promise<void> {
  const profile = await finance.getBudgetProfile();
  const tx = await finance.getTransaction(id);
  if (!profile || !tx || tx.userId !== profile.userId || tx.status !== "pending_approval") {
    throw new AppException("notFound", "This purchase is already decided.");
  }
  if (decision === "buy") await finance.overrideImpulseTransaction(id);
  else await finance.cancelTransactionAndSave(id);
}

/**
 * Reminders for purchases whose time to think is up. `reminded` keeps the ids already reminded
 * of while the app runs.
 */
export async function purchaseReminders(
  finance: FinanceService,
  reminded: Set<number>,
  language: Language,
  now: Date = new Date()
): Promise<Notice[]> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return [];
  const texts = MAIN_TEXTS[language];
  const notices: Notice[] = [];
  for (const tx of await pendingRows(finance, profile.userId, now)) {
    const late = now.getTime() - tx.createdAt.getTime() - THINK_MS;
    if (reminded.has(tx.id) || late < 0 || late > REMIND_WITHIN_MS) continue;
    reminded.add(tx.id);
    const amount = formatMoney(tx.amount, profile.currency || "UAH", language, true);
    notices.push({ title: texts.stillWant(tx.itemName, amount), body: texts.stillWantBody });
  }
  return notices;
}
