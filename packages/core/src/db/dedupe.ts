/**
 * Removes bank operations stored twice. Monobank lists a payment made by someone with shared
 * access to a card under two ids (one of them a hold that never settles), and older versions
 * stored both, so the payment counted double. Safe to run on every start.
 *
 * Copies are told apart by the card, the exact second, the amount and its direction, the merchant and its MCC.
 * The settled copy is kept; the other one is deleted and its id remembered, so it is not imported again.
 */
import type Database from "better-sqlite3";

interface StoredOperation {
  id: number;
  user_id: string;
  account_ref: number;
  created_at: number;
  amount: number;
  item_name: string;
  mcc: number | null;
  is_hold: number;
  status: string;
  direction: string;
  external_id: string;
  obligation_id: number | null;
}

const COUNTED = new Set(["approved_spent", "forced_override"]);

/** Which copy stays: one that counts, then a settled one, then the first stored. */
function better(a: StoredOperation, b: StoredOperation): StoredOperation {
  const score = (o: StoredOperation) => (COUNTED.has(o.status) ? 2 : 0) + (o.is_hold ? 0 : 1);
  if (score(a) !== score(b)) return score(a) > score(b) ? a : b;
  return a.id < b.id ? a : b;
}

export function removeDuplicateBankOperations(sqlite: Database.Database): number {
  const rows = sqlite
    .prepare(
      `SELECT t.id, t.user_id, t.account_ref, t.created_at, t.amount, t.item_name, t.mcc, t.is_hold, t.status, t.direction,
              t.external_id, t.obligation_id
         FROM transactions t
         JOIN (SELECT user_id, account_ref, created_at, amount FROM transactions
                WHERE source = 'monobank' AND external_id IS NOT NULL AND account_ref IS NOT NULL
                GROUP BY user_id, account_ref, created_at, amount HAVING COUNT(*) > 1) d
           ON d.user_id = t.user_id AND d.account_ref = t.account_ref AND d.created_at = t.created_at
          AND d.amount = t.amount
        WHERE t.source = 'monobank' AND t.external_id IS NOT NULL
        ORDER BY t.id`
    )
    .all() as StoredOperation[];
  if (rows.length === 0) return 0;

  const groups = new Map<string, StoredOperation[]>();
  for (const row of rows) {
    const key = [
      row.user_id,
      row.account_ref,
      row.created_at,
      row.amount,
      row.direction,
      row.item_name.trim(),
      row.mcc ?? "",
    ].join("|");
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }

  const remember = sqlite.prepare(
    `INSERT INTO skipped_bank_operations (user_id, external_id, reason, transaction_id, created_at)
     VALUES (?, ?, 'duplicate', ?, ?) ON CONFLICT DO NOTHING`
  );
  const moveBill = sqlite.prepare("UPDATE transactions SET obligation_id = ? WHERE id = ? AND obligation_id IS NULL");
  const movePayments = sqlite.prepare("UPDATE obligation_payments SET transaction_id = ? WHERE transaction_id = ?");
  const repoint = sqlite.prepare("UPDATE skipped_bank_operations SET transaction_id = ? WHERE transaction_id = ?");
  const dropCooldowns = sqlite.prepare("DELETE FROM impulse_cooldowns WHERE transaction_id = ?");
  const drop = sqlite.prepare("DELETE FROM transactions WHERE id = ?");
  const now = Math.floor(Date.now() / 1000);

  let removed = 0;
  sqlite.transaction(() => {
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const keep = group.reduce(better);
      for (const copy of group) {
        if (copy.id === keep.id) continue;
        // A copy that was linked to a bill hands the link over
        if (copy.obligation_id && !keep.obligation_id) {
          moveBill.run(copy.obligation_id, keep.id);
          keep.obligation_id = copy.obligation_id;
        }
        movePayments.run(keep.id, copy.id);
        repoint.run(keep.id, copy.id);
        remember.run(copy.user_id, copy.external_id, keep.id, now);
        dropCooldowns.run(copy.id);
        drop.run(copy.id);
        removed++;
      }
    }
  })();
  if (removed > 0) console.log(`🧹 Removed ${removed} bank operations that were stored twice`);
  return removed;
}
