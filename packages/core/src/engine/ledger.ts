// How each transaction affects spending. One place for the rules, so the daily limit,
// the analytics and the digests always agree.
import type { Transaction } from "../db/schema.js";

type LedgerTx = Pick<Transaction, "status" | "kind" | "amount" | "cashCovered" | "obligationId" | "category">;

const COUNTED_STATUSES = new Set(["approved_spent", "forced_override"]);

export function isCounted(tx: Pick<Transaction, "status">): boolean {
  return COUNTED_STATUSES.has(tx.status);
}

/**
 * Money spent by this transaction (negative for a refund).
 * Transfers between own cards, savings and income do not count.
 * A cash withdrawal counts in full; a cash purchase typed later only adds the part
 * that was not already covered by that withdrawal.
 */
export function spendingAmount(tx: LedgerTx): number {
  if (!isCounted(tx)) return 0;
  switch (tx.kind) {
    case "expense":
      return tx.amount - (tx.cashCovered || 0);
    case "cash_withdrawal":
      return tx.amount;
    case "refund":
      return -tx.amount;
    default:
      return 0;
  }
}

/** Spending that comes out of the daily limit: bills the budget already reserved do not. */
export function discretionaryAmount(tx: LedgerTx): number {
  if (tx.obligationId) return 0;
  return spendingAmount(tx);
}

export function sumSpending(txs: LedgerTx[], discretionaryOnly = true): number {
  return txs.reduce((sum, tx) => sum + (discretionaryOnly ? discretionaryAmount(tx) : spendingAmount(tx)), 0);
}

/**
 * Spending per category. A cash purchase is shown in its own category, and the cash it used is
 * taken out of the "cash" category. Categories where refunds exceed purchases are left out.
 */
export function spendingByCategory(txs: LedgerTx[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const tx of txs) {
    for (const [category, amount] of categoryShares(tx)) {
      if (amount !== 0) totals.set(category, (totals.get(category) || 0) + amount);
    }
  }
  for (const [category, amount] of totals) {
    if (amount <= 0) totals.delete(category);
  }
  return totals;
}

/** What one transaction adds to each category (negative for a refund, or cash it used up). */
export function categoryShares(tx: LedgerTx): [string, number][] {
  if (!isCounted(tx)) return [];
  // A card payment of a fixed bill (rent paid by transfer...) is shown as a bill, not as its merchant
  const category = tx.obligationId ? "bills" : tx.category || "general";
  if (tx.kind === "expense") {
    return tx.cashCovered
      ? [
          [category, tx.amount],
          ["cash", -tx.cashCovered],
        ]
      : [[category, tx.amount]];
  }
  if (tx.kind === "cash_withdrawal") return [["cash", tx.amount]];
  if (tx.kind === "refund") return [[category, -tx.amount]];
  return [];
}
