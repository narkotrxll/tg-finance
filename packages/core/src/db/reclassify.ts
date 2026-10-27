/**
 * Puts bank operations stored by an older classifier into the categories the current one picks.
 * Runs once per CLASSIFIER_VERSION, tracked in SQLite's user_version.
 *
 * Only what the household never touched changes: operations with a rule of theirs, linked to a
 * bill, marked as salary or paired into a transfer keep what they have. Purchases and refunds may
 * get a new category, and a payment from a person that was taken for a refund becomes income.
 */
import type Database from "better-sqlite3";
import type { MerchantRule, TransactionKind } from "./schema.js";
import { classifyBankOperation, normalizeMerchant, type ClassifierContext } from "../services/bank_classifier.js";

/** Raise when the classifier changes in a way stored operations should follow. */
export const CLASSIFIER_VERSION = 1;

interface StoredOperation {
  id: number;
  user_id: string;
  amount: number;
  item_name: string;
  category: string | null;
  kind: TransactionKind;
  direction: "in" | "out";
  mcc: number | null;
  counter_iban: string | null;
}

export function reclassifyBankHistory(sqlite: Database.Database): number {
  const version = sqlite.pragma("user_version", { simple: true }) as number;
  if (version >= CLASSIFIER_VERSION) return 0;

  const operations = sqlite
    .prepare(
      `SELECT id, user_id, amount, item_name, category, kind, direction, mcc, counter_iban FROM transactions
        WHERE source = 'monobank' AND kind IN ('expense', 'refund') AND rule_id IS NULL
          AND obligation_id IS NULL AND is_salary = 0`
    )
    .all() as StoredOperation[];
  const contexts = new Map<string, ClassifierContext>();
  const contextOf = (householdId: string) => {
    let context = contexts.get(householdId);
    if (!context) {
      context = loadContext(sqlite, householdId);
      contexts.set(householdId, context);
    }
    return context;
  };

  // Older operations were stored without their MCC; the same shop's later ones have it.
  const knownMcc = new Map<string, number>();
  const withMcc = sqlite
    .prepare(
      `SELECT user_id, item_name, mcc FROM transactions WHERE source = 'monobank' AND mcc IS NOT NULL AND mcc > 0
        ORDER BY created_at`
    )
    .all() as { user_id: string; item_name: string; mcc: number }[];
  for (const row of withMcc) knownMcc.set(`${row.user_id}|${normalizeMerchant(row.item_name)}`, row.mcc);

  const update = sqlite.prepare("UPDATE transactions SET kind = ?, category = ? WHERE id = ?");
  let changed = 0;
  sqlite.transaction(() => {
    for (const op of operations) {
      const now = classifyBankOperation(
        {
          amount: op.direction === "out" ? -op.amount : op.amount,
          description: op.item_name,
          mcc: op.mcc ?? knownMcc.get(`${op.user_id}|${normalizeMerchant(op.item_name)}`) ?? 0,
          counterIban: op.counter_iban ?? undefined,
        },
        contextOf(op.user_id)
      );
      // A rule of the household matches now: what they taught is already in this operation.
      if (now.ruleId !== null) continue;
      const sameKind = now.kind === op.kind;
      const refundWasIncome = op.kind === "refund" && now.kind === "income";
      if (!sameKind && !refundWasIncome) continue;
      if (sameKind && now.category === op.category) continue;
      // Knowing less than when it was stored is no reason to forget a category.
      if (sameKind && now.category === "general" && op.category && op.category !== "general") continue;
      update.run(now.kind, now.category, op.id);
      changed++;
    }
    sqlite.pragma(`user_version = ${CLASSIFIER_VERSION}`);
  })();
  return changed;
}

function loadContext(sqlite: Database.Database, householdId: string): ClassifierContext {
  const accounts = sqlite
    .prepare("SELECT iban, account_name, is_jar FROM monobank_accounts WHERE user_id = ?")
    .all(householdId) as { iban: string | null; account_name: string; is_jar: number }[];
  const rules = sqlite
    .prepare(
      `SELECT id, household_id, match_field, match_value, category, kind, is_salary, label, created_at
         FROM merchant_rules WHERE household_id = ? ORDER BY id DESC`
    )
    .all(householdId) as {
    id: number;
    household_id: string;
    match_field: MerchantRule["matchField"];
    match_value: string;
    category: string | null;
    kind: TransactionKind | null;
    is_salary: number;
    label: string | null;
    created_at: number;
  }[];
  return {
    householdIbans: new Set(accounts.map((a) => a.iban).filter((iban): iban is string => Boolean(iban))),
    jarTitles: accounts.filter((a) => a.is_jar).map((a) => a.account_name),
    rules: rules.map((r) => ({
      id: r.id,
      householdId: r.household_id,
      matchField: r.match_field,
      matchValue: r.match_value,
      category: r.category,
      kind: r.kind,
      isSalary: Boolean(r.is_salary),
      label: r.label,
      createdAt: new Date(r.created_at * 1000),
    })),
  };
}
