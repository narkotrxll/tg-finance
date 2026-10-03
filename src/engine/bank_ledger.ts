// Bank side of the budget: linked accounts, imported operations, what the household taught
// the bot (rules), transfers between the partners' cards, bills paid by card and salaries.
import { and, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import type { DatabaseInstance } from "../db/index.js";
import {
  fixedObligations,
  merchantRules,
  monobankAccounts,
  obligationPayments,
  transactions,
  FixedObligation,
  MerchantRule,
  MonobankAccount,
  Transaction,
  TransactionKind,
} from "../db/schema.js";
import { encryptSecret } from "../security/secrets.js";
import type { MonobankClientInfo, MonobankStatementItem } from "../services/monobank.js";
import {
  classifyBankOperation,
  isTransferPair,
  normalizeMerchant,
  type Classification,
  type ClassifierContext,
} from "../services/bank_classifier.js";
import { currencyRates, UAH } from "../services/currency.js";
import { periodKey, type SalaryRecord } from "./cashflow.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface RecordOperationParams {
  householdId: string;
  account: Pick<MonobankAccount, "id" | "memberId" | "accountName" | "currencyCode">;
  item: MonobankStatementItem;
  context: ClassifierContext;
  /** Default merchant name when the bank sends an empty description. */
  defaultName: string;
}

export interface RecordOperationResult {
  tx: Transaction;
  created: boolean;
  /** An existing hold got its final amount. */
  updated: boolean;
  /** The other half of a transfer between the household's cards, found just now. */
  pairedWith: Transaction | null;
  classification: Classification;
}

/** Monobank amounts are in the card currency; the budget works in hryvnias. */
export function operationAmountUah(item: MonobankStatementItem, accountCurrency: number): number | null {
  if (accountCurrency === UAH) return Math.abs(item.amount);
  if (item.currencyCode === UAH) return Math.abs(item.operationAmount);
  return currencyRates.toUah(Math.abs(item.amount), accountCurrency);
}

export class BankLedgerService {
  constructor(private db: DatabaseInstance) {}

  // ==========================================
  // ACCOUNTS
  // ==========================================

  public async getAccounts(householdId: string): Promise<MonobankAccount[]> {
    return this.db.select().from(monobankAccounts).where(eq(monobankAccounts.userId, householdId));
  }

  /**
   * Saves every card and jar of a Monobank client. Cards in hryvnias are tracked by default,
   * a business (FOP) or currency account is not: it can be switched on in the card list.
   */
  public async upsertClientAccounts(params: {
    householdId: string;
    memberId: string;
    token: string;
    clientInfo: MonobankClientInfo;
    nameForType: (type: string) => string;
  }): Promise<{ added: number; updated: number }> {
    const { householdId, memberId, token, clientInfo } = params;
    const encrypted = encryptSecret(token.trim());
    const nowSec = Math.floor(Date.now() / 1000);
    const existing = await this.getAccounts(householdId);
    let added = 0;
    let updated = 0;

    for (const acc of clientInfo.accounts || []) {
      const pan = acc.maskedPan?.[0] ?? null;
      const found = existing.find((e) => e.accountId === acc.id);
      if (found) {
        await this.db
          .update(monobankAccounts)
          .set({
            token: encrypted,
            memberId: found.memberId ?? memberId,
            iban: acc.iban ?? found.iban,
            accountType: acc.type,
            balance: acc.balance,
            creditLimit: acc.creditLimit || 0,
            balanceUpdatedAt: nowSec,
          })
          .where(eq(monobankAccounts.id, found.id));
        updated++;
        continue;
      }
      const last4 = pan ? ` ••${pan.slice(-4)}` : "";
      await this.db.insert(monobankAccounts).values({
        userId: householdId,
        memberId,
        token: encrypted,
        accountName: `${params.nameForType(acc.type)}${last4}`,
        accountId: acc.id,
        maskedPan: pan,
        currencyCode: acc.currencyCode,
        iban: acc.iban ?? null,
        accountType: acc.type,
        isJar: false,
        isTracked: acc.currencyCode === UAH && acc.type !== "fop",
        balance: acc.balance,
        creditLimit: acc.creditLimit || 0,
        balanceUpdatedAt: nowSec,
        lastSyncTime: null, // first sync loads the last month silently
        createdAt: new Date(),
      });
      added++;
    }

    for (const jar of clientInfo.jars || []) {
      const found = existing.find((e) => e.accountId === jar.id);
      if (found) {
        await this.db
          .update(monobankAccounts)
          .set({ token: encrypted, accountName: jar.title, balance: jar.balance, balanceUpdatedAt: nowSec })
          .where(eq(monobankAccounts.id, found.id));
        updated++;
        continue;
      }
      await this.db.insert(monobankAccounts).values({
        userId: householdId,
        memberId,
        token: encrypted,
        accountName: jar.title,
        accountId: jar.id,
        currencyCode: jar.currencyCode,
        accountType: "jar",
        isJar: true,
        isTracked: true,
        balance: jar.balance,
        creditLimit: 0,
        balanceUpdatedAt: nowSec,
        lastSyncTime: nowSec, // jars are not polled: their balance comes with the client info
        createdAt: new Date(),
      });
      added++;
    }
    return { added, updated };
  }

  public async setAccountTracked(accountRowId: number, householdId: string, tracked: boolean): Promise<boolean> {
    const rows = await this.db
      .update(monobankAccounts)
      .set({ isTracked: tracked })
      .where(and(eq(monobankAccounts.id, accountRowId), eq(monobankAccounts.userId, householdId)))
      .returning();
    return rows.length > 0;
  }

  public async updateBalance(accountRowId: number, balance: number, atSec: number, creditLimit?: number): Promise<void> {
    const rows = await this.db.select().from(monobankAccounts).where(eq(monobankAccounts.id, accountRowId)).limit(1);
    const acc = rows[0];
    // An older statement page must not overwrite a newer balance
    if (!acc || (acc.balanceUpdatedAt && acc.balanceUpdatedAt > atSec)) return;
    await this.db
      .update(monobankAccounts)
      .set({ balance, balanceUpdatedAt: atSec, ...(creditLimit !== undefined ? { creditLimit } : {}) })
      .where(eq(monobankAccounts.id, accountRowId));
  }

  /**
   * Own money on the tracked cards in hryvnias. A used credit limit makes it negative:
   * that debt has to be covered before anything is "free".
   */
  public async getAvailableOnCards(householdId: string): Promise<{ available: number; hasBalances: boolean }> {
    const accounts = await this.getAccounts(householdId);
    let available = 0;
    let hasBalances = false;
    for (const acc of accounts) {
      if (acc.isJar || !acc.isTracked || acc.balance === null || acc.balance === undefined) continue;
      const own = currencyRates.toUah(acc.balance - (acc.creditLimit || 0), acc.currencyCode);
      if (own === null) continue;
      available += own;
      hasBalances = true;
    }
    return { available, hasBalances };
  }

  public async getClassifierContext(householdId: string): Promise<ClassifierContext> {
    const accounts = await this.getAccounts(householdId);
    return {
      householdIbans: new Set(accounts.map((a) => a.iban).filter((x): x is string => Boolean(x))),
      jarTitles: accounts.filter((a) => a.isJar).map((a) => a.accountName),
      rules: await this.getRules(householdId),
    };
  }

  // ==========================================
  // OPERATIONS
  // ==========================================

  /**
   * Stores one bank operation (or updates a hold that has settled). Classification decides
   * whether it is spending; transfers between the partners' cards cancel each other out.
   * Returns null when the amount cannot be converted to hryvnias yet.
   */
  public async recordOperation(p: RecordOperationParams): Promise<RecordOperationResult | null> {
    const { item, account } = p;
    const amount = operationAmountUah(item, account.currencyCode);
    if (amount === null) return null;

    const existing = await this.db
      .select()
      .from(transactions)
      .where(and(eq(transactions.externalId, item.id), eq(transactions.userId, p.householdId)))
      .limit(1);

    const classification = classifyBankOperation(
      {
        amount: item.amount,
        description: item.description || "",
        mcc: item.mcc,
        counterIban: item.counterIban,
        counterEdrpou: item.counterEdrpou,
        counterName: item.counterName,
      },
      p.context
    );

    if (existing[0]) {
      const tx = existing[0];
      const changed = tx.amount !== amount || tx.isHold !== Boolean(item.hold);
      if (!changed) {
        return { tx, created: false, updated: false, pairedWith: null, classification };
      }
      const [updatedTx] = await this.db
        .update(transactions)
        .set({ amount, isHold: Boolean(item.hold) })
        .where(eq(transactions.id, tx.id))
        .returning();
      return { tx: updatedTx, created: false, updated: true, pairedWith: null, classification };
    }

    const [tx] = await this.db
      .insert(transactions)
      .values({
        userId: p.householdId,
        amount,
        itemName: item.description?.trim() || p.defaultName,
        category: classification.category,
        status: "approved_spent",
        isImpulseOverride: false,
        externalId: item.id,
        source: "monobank",
        cardLabel: account.accountName,
        kind: classification.kind,
        direction: classification.direction,
        memberId: account.memberId,
        accountRef: account.id,
        mcc: item.mcc,
        counterIban: item.counterIban ?? null,
        counterName: item.counterName ?? null,
        isHold: Boolean(item.hold),
        originalAmount: account.currencyCode === UAH ? null : Math.abs(item.amount),
        originalCurrency: account.currencyCode === UAH ? null : account.currencyCode,
        isSalary: classification.isSalary,
        ruleId: classification.ruleId,
        createdAt: new Date(item.time * 1000),
      })
      .onConflictDoNothing()
      .returning();
    if (!tx) {
      // Stored a moment ago by a parallel delivery (webhook + polling)
      const stored = await this.db
        .select()
        .from(transactions)
        .where(and(eq(transactions.externalId, item.id), eq(transactions.userId, p.householdId)))
        .limit(1);
      return { tx: stored[0], created: false, updated: false, pairedWith: null, classification };
    }

    let result = tx;
    let pairedWith: Transaction | null = null;
    if (tx.kind === "expense" || tx.kind === "income" || tx.kind === "transfer") {
      pairedWith = await this.pairTransfer(tx);
      if (pairedWith) {
        result = (await this.getTransaction(tx.id)) ?? tx;
      }
    }
    if (!pairedWith && result.kind === "expense") {
      result = (await this.matchObligation(result)) ?? result;
    }
    return { tx: result, created: true, updated: false, pairedWith, classification };
  }

  public async getTransaction(id: number): Promise<Transaction | null> {
    const rows = await this.db.select().from(transactions).where(eq(transactions.id, id)).limit(1);
    return rows[0] ?? null;
  }

  /** Finds the other half of a transfer between household cards and marks both as a transfer. */
  private async pairTransfer(tx: Transaction): Promise<Transaction | null> {
    const time = tx.createdAt.getTime();
    const candidates = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, tx.userId),
          eq(transactions.source, "monobank"),
          eq(transactions.amount, tx.amount),
          ne(transactions.id, tx.id),
          ne(transactions.direction, tx.direction),
          inArray(transactions.kind, ["expense", "income", "transfer"]),
          gte(transactions.createdAt, new Date(time - 15 * 60 * 1000)),
          lte(transactions.createdAt, new Date(time + 15 * 60 * 1000))
        )
      );

    const asPair = (t: Transaction) => ({
      amount: t.amount,
      time: Math.floor(t.createdAt.getTime() / 1000),
      accountRef: t.accountRef,
      mcc: t.mcc,
      itemName: t.itemName,
      counterIban: t.counterIban,
    });
    const other = candidates.find((c) => {
      const [out, inc] = tx.direction === "out" ? [tx, c] : [c, tx];
      return isTransferPair(asPair(out), asPair(inc));
    });
    if (!other) return null;

    await this.db
      .update(transactions)
      .set({ kind: "transfer", category: "transfers", obligationId: null, isSalary: false })
      .where(inArray(transactions.id, [tx.id, other.id]));
    await this.db.delete(obligationPayments).where(inArray(obligationPayments.transactionId, [tx.id, other.id]));
    return (await this.getTransaction(other.id)) ?? other;
  }

  // ==========================================
  // BILLS PAID BY CARD
  // ==========================================

  private async getPaidPeriods(obligationId: number): Promise<Set<string>> {
    const rows = await this.db
      .select({ periodKey: obligationPayments.periodKey })
      .from(obligationPayments)
      .where(eq(obligationPayments.obligationId, obligationId));
    return new Set(rows.map((r) => r.periodKey));
  }

  public async getObligationsWithPayments(
    householdId: string
  ): Promise<Array<FixedObligation & { paidPeriods: Set<string> }>> {
    const obligations = await this.db.select().from(fixedObligations).where(eq(fixedObligations.userId, householdId));
    const result = [];
    for (const o of obligations) {
      result.push({ ...o, paidPeriods: await this.getPaidPeriods(o.id) });
    }
    return result;
  }

  /**
   * Links a card payment to a fixed obligation when the merchant matches (a learned pattern,
   * or the obligation name in the description) and the amount is close. Such a payment does not
   * reduce the daily limit: the budget had already set the money aside.
   */
  private async matchObligation(tx: Transaction): Promise<Transaction | null> {
    const obligations = await this.db.select().from(fixedObligations).where(eq(fixedObligations.userId, tx.userId));
    const merchant = normalizeMerchant(tx.itemName);
    const key = periodKey(tx.createdAt);

    for (const o of obligations) {
      if (o.source === "credit_limit") continue;
      const amountClose = (tolerance: number) => o.amount <= 0 || Math.abs(tx.amount - o.amount) <= o.amount * tolerance;
      const byPattern = o.matchPattern ? merchant.includes(o.matchPattern) && amountClose(0.3) : false;
      const nameText = normalizeMerchant(o.name);
      const byName = nameText.length >= 4 && merchant.includes(nameText) && amountClose(0.15);
      if (!byPattern && !byName) continue;
      if ((await this.getPaidPeriods(o.id)).has(key)) continue;
      return this.linkObligation(tx, o.id, false);
    }
    return null;
  }

  /** Marks a transaction as the payment of an obligation; `learn` remembers the merchant for next months. */
  public async linkObligation(tx: Transaction, obligationId: number, learn: boolean): Promise<Transaction | null> {
    const rows = await this.db
      .select()
      .from(fixedObligations)
      .where(and(eq(fixedObligations.id, obligationId), eq(fixedObligations.userId, tx.userId)))
      .limit(1);
    const obligation = rows[0];
    if (!obligation) return null;

    await this.db
      .insert(obligationPayments)
      .values({
        obligationId,
        householdId: tx.userId,
        periodKey: periodKey(tx.createdAt),
        transactionId: tx.id,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [obligationPayments.obligationId, obligationPayments.periodKey],
        set: { transactionId: tx.id },
      });
    if (learn) {
      await this.db
        .update(fixedObligations)
        .set({ matchPattern: normalizeMerchant(tx.itemName) })
        .where(eq(fixedObligations.id, obligationId));
    }
    const [updated] = await this.db
      .update(transactions)
      .set({ obligationId })
      .where(eq(transactions.id, tx.id))
      .returning();
    return updated;
  }

  /** "Already paid" for this month without a matching card payment (paid in cash, by someone else...). */
  public async markObligationPaid(householdId: string, obligationId: number, date = new Date()): Promise<boolean> {
    const rows = await this.db
      .select()
      .from(fixedObligations)
      .where(and(eq(fixedObligations.id, obligationId), eq(fixedObligations.userId, householdId)))
      .limit(1);
    if (!rows[0]) return false;
    await this.db
      .insert(obligationPayments)
      .values({ obligationId, householdId, periodKey: periodKey(date), createdAt: new Date() })
      .onConflictDoNothing();
    return true;
  }

  // ==========================================
  // RULES (WHAT THE HOUSEHOLD TAUGHT THE BOT)
  // ==========================================

  public async getRules(householdId: string): Promise<MerchantRule[]> {
    return this.db
      .select()
      .from(merchantRules)
      .where(eq(merchantRules.householdId, householdId))
      .orderBy(desc(merchantRules.id));
  }

  /** The most specific key of a transaction: its counterparty IBAN, otherwise the merchant text. */
  private ruleKey(tx: Transaction): { matchField: "counter_iban" | "description"; matchValue: string } {
    if (tx.counterIban) return { matchField: "counter_iban", matchValue: tx.counterIban };
    return { matchField: "description", matchValue: normalizeMerchant(tx.itemName) };
  }

  private async upsertRule(
    householdId: string,
    key: { matchField: "counter_iban" | "description"; matchValue: string },
    values: { category?: string | null; kind?: TransactionKind | null; isSalary?: boolean; label?: string | null }
  ): Promise<MerchantRule> {
    const existing = await this.db
      .select()
      .from(merchantRules)
      .where(
        and(
          eq(merchantRules.householdId, householdId),
          eq(merchantRules.matchField, key.matchField),
          eq(merchantRules.matchValue, key.matchValue)
        )
      )
      .limit(1);
    if (existing[0]) {
      const [updated] = await this.db
        .update(merchantRules)
        .set(values)
        .where(eq(merchantRules.id, existing[0].id))
        .returning();
      return updated;
    }
    const [created] = await this.db
      .insert(merchantRules)
      .values({ householdId, ...key, ...values, createdAt: new Date() })
      .returning();
    return created;
  }

  /** Bank transactions of the household from the same merchant / counterparty. */
  private async sameCounterparty(tx: Transaction): Promise<Transaction[]> {
    const key = this.ruleKey(tx);
    const rows = await this.db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, tx.userId), eq(transactions.source, "monobank")));
    return rows.filter((r) =>
      key.matchField === "counter_iban"
        ? r.counterIban === key.matchValue
        : !r.counterIban && normalizeMerchant(r.itemName) === key.matchValue
    );
  }

  /** New category for this merchant: this transaction, its history and all future ones. */
  public async setCategory(tx: Transaction, category: string): Promise<number> {
    const rule = await this.upsertRule(tx.userId, this.ruleKey(tx), { category });
    const same = (await this.sameCounterparty(tx)).filter((r) => r.kind === "expense" || r.kind === "refund");
    const ids = Array.from(new Set([tx.id, ...same.map((r) => r.id)]));
    await this.db.update(transactions).set({ category, ruleId: rule.id }).where(inArray(transactions.id, ids));
    return ids.length;
  }

  /**
   * "Not spending": a transfer between us, money moved to savings, or back to an expense.
   * Remembered for the counterparty, so the next one is classified right away.
   */
  public async setKind(tx: Transaction, kind: TransactionKind): Promise<Transaction | null> {
    const category = kind === "transfer" ? "transfers" : kind === "savings" ? "savings" : undefined;
    const effectiveKind: TransactionKind =
      kind === "expense" && tx.direction === "in" ? "refund" : kind === "income" && tx.direction === "out" ? "expense" : kind;
    if (tx.source === "monobank") {
      await this.upsertRule(tx.userId, this.ruleKey(tx), { kind, ...(category ? { category } : {}) });
    }
    const [updated] = await this.db
      .update(transactions)
      .set({
        kind: effectiveKind,
        ...(category ? { category } : {}),
        ...(effectiveKind !== "expense" ? { obligationId: null } : {}),
        ...(effectiveKind !== "income" ? { isSalary: false } : {}),
      })
      .where(eq(transactions.id, tx.id))
      .returning();
    if (effectiveKind !== "expense") {
      await this.db.delete(obligationPayments).where(eq(obligationPayments.transactionId, tx.id));
    }
    return updated ?? null;
  }

  /**
   * "This is a salary": every payment from this employer (past and future) becomes a salary,
   * and the budget learns on which day and how much money arrives.
   */
  public async markSalary(tx: Transaction, label: string): Promise<number> {
    const rule = await this.upsertRule(tx.userId, this.ruleKey(tx), {
      kind: "income",
      isSalary: true,
      label,
      category: "income",
    });
    const same = (await this.sameCounterparty(tx)).filter((r) => r.direction === "in");
    const ids = Array.from(new Set([tx.id, ...same.map((r) => r.id)]));
    await this.db
      .update(transactions)
      .set({ kind: "income", category: "income", isSalary: true, ruleId: rule.id })
      .where(inArray(transactions.id, ids));
    return ids.length;
  }

  public async unmarkSalary(tx: Transaction): Promise<void> {
    if (tx.ruleId) {
      await this.db.update(merchantRules).set({ isSalary: false }).where(eq(merchantRules.id, tx.ruleId));
      await this.db.update(transactions).set({ isSalary: false }).where(eq(transactions.ruleId, tx.ruleId));
    }
    await this.db.update(transactions).set({ isSalary: false }).where(eq(transactions.id, tx.id));
  }

  /** Recognized salary payments of the last months, oldest first. */
  public async getSalaryRecords(householdId: string, now = new Date()): Promise<SalaryRecord[]> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, householdId),
          eq(transactions.isSalary, true),
          eq(transactions.kind, "income"),
          gte(transactions.createdAt, new Date(now.getTime() - 200 * DAY_MS))
        )
      );
    const rules = new Map((await this.getRules(householdId)).map((r) => [r.id, r]));
    return rows
      .filter((r) => r.status === "approved_spent")
      .map((r) => ({
        streamKey: r.ruleId ? `rule:${r.ruleId}` : `name:${normalizeMerchant(r.itemName)}`,
        label: (r.ruleId && rules.get(r.ruleId)?.label) || r.itemName,
        amount: r.amount,
        date: r.createdAt,
      }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  // ==========================================
  // CASH
  // ==========================================

  /**
   * Cash withdrawn in the last 30 days that no typed purchase has used yet.
   * A cash purchase typed in the chat uses it first, so it is not counted twice.
   */
  public async getUnallocatedCash(householdId: string, now = new Date()): Promise<number> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.userId, householdId), gte(transactions.createdAt, new Date(now.getTime() - 30 * DAY_MS)))
      );
    let cash = 0;
    for (const r of rows) {
      if (r.status !== "approved_spent" && r.status !== "forced_override") continue;
      if (r.kind === "cash_withdrawal") cash += r.amount;
      else if (r.kind === "refund" && r.category === "cash") cash -= r.amount;
      cash -= r.cashCovered || 0;
    }
    return Math.max(0, cash);
  }
}
