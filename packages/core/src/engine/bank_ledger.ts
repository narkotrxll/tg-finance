// Bank side of the budget: linked accounts, imported operations, what the household taught
// the bot (rules), transfers between the partners' cards, bills paid by card and salaries.
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, ne } from "drizzle-orm";
import type { DatabaseInstance } from "../db/types.js";
import {
  fixedObligations,
  impulseCooldowns,
  merchantRules,
  monobankAccounts,
  obligationPayments,
  skippedBankOperations,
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
import { isCounted, spendingAmount } from "./ledger.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ObligationState extends FixedObligation {
  /** Months marked as fully paid ("YYYY-MM"). */
  paidPeriods: Set<string>;
  /** Linked card payments per month. */
  paidAmounts: Map<string, number>;
  /** What to set aside per month: learned from the payments for a variable bill. */
  expectedAmount: number;
  isVariable: boolean;
  patterns: string[];
}

export interface LinkResult {
  tx: Transaction;
  /** The payment was far from the typed amount: the bill is now treated as variable. */
  becameVariable: boolean;
  /** Earlier payments to the same merchant that were linked as well. */
  alsoLinked: number;
}

/** Learned merchants of a bill (stored one per line). */
export function patternsOf(o: Pick<FixedObligation, "matchPattern">): string[] {
  return (o.matchPattern || "")
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean);
}

export interface RecordOperationParams {
  householdId: string;
  account: Pick<MonobankAccount, "id" | "memberId" | "accountName" | "currencyCode">;
  item: MonobankStatementItem;
  context: ClassifierContext;
  /** Default merchant name when the bank sends an empty description. */
  defaultName: string;
}

export interface RecordOperationResult {
  /** Null only for a skipped operation that was deleted. */
  tx: Transaction | null;
  created: boolean;
  /** An existing hold got its final amount. */
  updated: boolean;
  /** The other half of a transfer between the household's cards, found just now. */
  pairedWith: Transaction | null;
  classification: Classification;
  /** Deleted by the household or a second copy of a stored operation: nothing new was stored. */
  skipped?: boolean;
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

  public async updateBalance(
    accountRowId: number,
    balance: number,
    atSec: number,
    creditLimit?: number
  ): Promise<void> {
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

    if (!existing[0]) {
      const skipped = await this.skippedOperation(p.householdId, item.id);
      if (skipped) {
        // Deleted by the household, or the second copy of an operation that is already stored
        const kept = skipped.transactionId ? await this.getTransaction(skipped.transactionId) : null;
        return { tx: kept, created: false, updated: false, pairedWith: null, classification, skipped: true };
      }
      const twin = await this.findTwin(p.householdId, account.id, item, amount);
      if (twin) return this.mergeTwin(p.householdId, twin, item, amount, classification);
    }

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

  private async skippedOperation(householdId: string, externalId: string) {
    const rows = await this.db
      .select()
      .from(skippedBankOperations)
      .where(and(eq(skippedBankOperations.userId, householdId), eq(skippedBankOperations.externalId, externalId)))
      .limit(1);
    return rows[0] ?? null;
  }

  /**
   * The same payment already stored under another id. Monobank lists a payment made by someone
   * with shared access to a card twice: the same second, amount and merchant, one copy as a hold
   * that never settles. Two real purchases cannot share the exact second, amount and merchant.
   */
  private async findTwin(
    householdId: string,
    accountRowId: number,
    item: MonobankStatementItem,
    amount: number
  ): Promise<Transaction | null> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, householdId),
          eq(transactions.source, "monobank"),
          eq(transactions.accountRef, accountRowId),
          eq(transactions.createdAt, new Date(item.time * 1000)),
          eq(transactions.amount, amount),
          eq(transactions.direction, item.amount < 0 ? "out" : "in"),
          ne(transactions.externalId, item.id)
        )
      );
    const name = item.description?.trim() || "";
    return rows.find((tx) => (tx.mcc ?? null) === (item.mcc ?? null) && (!name || tx.itemName.trim() === name)) ?? null;
  }

  /**
   * Keeps one operation for both copies. The settled copy's id is the one to follow (its amount can
   * still change), so a stored hold takes it over and its own id is remembered as the copy.
   */
  private async mergeTwin(
    householdId: string,
    twin: Transaction,
    item: MonobankStatementItem,
    amount: number,
    classification: Classification
  ): Promise<RecordOperationResult> {
    let tx = twin;
    let copyId = item.id;
    if (twin.isHold && !item.hold && twin.externalId) {
      copyId = twin.externalId;
      [tx] = await this.db
        .update(transactions)
        .set({ externalId: item.id, isHold: false, amount })
        .where(eq(transactions.id, twin.id))
        .returning();
    }
    await this.db
      .insert(skippedBankOperations)
      .values({ userId: householdId, externalId: copyId, reason: "duplicate", transactionId: twin.id })
      .onConflictDoNothing();
    return { tx, created: false, updated: tx !== twin, pairedWith: null, classification, skipped: true };
  }

  /**
   * Removes an operation for good. A bank operation is remembered as deleted, so the next sync
   * does not bring it back.
   */
  public async deleteOperation(id: number, householdId: string): Promise<Transaction | null> {
    const tx = await this.getTransaction(id);
    if (!tx || tx.userId !== householdId) return null;
    this.db.transaction((db) => {
      if (tx.externalId) {
        db.insert(skippedBankOperations)
          .values({ userId: householdId, externalId: tx.externalId, reason: "deleted", transactionId: null })
          .onConflictDoUpdate({
            target: [skippedBankOperations.userId, skippedBankOperations.externalId],
            set: { reason: "deleted", transactionId: null },
          })
          .run();
      }
      // Copies that pointed at it go with it
      db.update(skippedBankOperations)
        .set({ reason: "deleted", transactionId: null })
        .where(and(eq(skippedBankOperations.userId, householdId), eq(skippedBankOperations.transactionId, id)))
        .run();
      db.delete(obligationPayments).where(eq(obligationPayments.transactionId, id)).run();
      db.delete(impulseCooldowns).where(eq(impulseCooldowns.transactionId, id)).run();
      db.delete(transactions).where(eq(transactions.id, id)).run();
    });
    return tx;
  }

  /** Who paid for one operation (a partner paying with a shared card, say). */
  public async setMember(txId: number, householdId: string, memberId: string): Promise<boolean> {
    const rows = await this.db
      .update(transactions)
      .set({ memberId })
      .where(and(eq(transactions.id, txId), eq(transactions.userId, householdId)))
      .returning({ id: transactions.id });
    return rows.length > 0;
  }

  /** Whose card this is: the card and every operation made with it move to that household member. */
  public async setAccountMember(accountRowId: number, householdId: string, memberId: string): Promise<number> {
    const rows = await this.db
      .update(monobankAccounts)
      .set({ memberId })
      .where(and(eq(monobankAccounts.id, accountRowId), eq(monobankAccounts.userId, householdId)))
      .returning();
    if (rows.length === 0) return -1;
    const moved = await this.db
      .update(transactions)
      .set({ memberId })
      .where(
        and(
          eq(transactions.userId, householdId),
          eq(transactions.source, "monobank"),
          eq(transactions.accountRef, accountRowId)
        )
      )
      .returning({ id: transactions.id });
    return moved.length;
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

  /** Card payments linked to each bill, summed per month (last ~7 months). */
  private async getLinkedAmounts(householdId: string, now = new Date()): Promise<Map<number, Map<string, number>>> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, householdId),
          isNotNull(transactions.obligationId),
          gte(transactions.createdAt, new Date(now.getTime() - 220 * DAY_MS))
        )
      );
    const result = new Map<number, Map<string, number>>();
    for (const tx of rows) {
      const amount = spendingAmount(tx);
      if (!tx.obligationId || amount === 0) continue;
      const months = result.get(tx.obligationId) || new Map<string, number>();
      const key = periodKey(tx.createdAt);
      months.set(key, (months.get(key) || 0) + amount);
      result.set(tx.obligationId, months);
    }
    return result;
  }

  /**
   * Every bill with what is known about it: months marked as paid, linked card payments per month
   * and the amount to expect. A variable bill (utilities) expects the average of its last three
   * finished months; until there is history, the amount typed when it was created.
   */
  public async getObligationsWithPayments(householdId: string, now = new Date()): Promise<ObligationState[]> {
    const obligations = await this.db.select().from(fixedObligations).where(eq(fixedObligations.userId, householdId));
    const linked = await this.getLinkedAmounts(householdId, now);
    const currentKey = periodKey(now);
    const result: ObligationState[] = [];
    for (const o of obligations) {
      const paidAmounts = linked.get(o.id) || new Map<string, number>();
      const variable = o.amountMode === "variable";
      let expectedAmount = o.amount;
      if (variable) {
        const finished = [...paidAmounts.entries()]
          .filter(([key, amount]) => key < currentKey && amount > 0)
          .sort(([a], [b]) => b.localeCompare(a))
          .slice(0, 3)
          .map(([, amount]) => amount);
        if (finished.length > 0) {
          expectedAmount = Math.round(finished.reduce((sum, v) => sum + v, 0) / finished.length);
        }
      }
      result.push({
        ...o,
        paidPeriods: await this.getPaidPeriods(o.id),
        paidAmounts,
        expectedAmount,
        isVariable: variable,
        patterns: patternsOf(o),
      });
    }
    return result;
  }

  /** Does this payment look like the bill? A learned merchant, or the bill's name in the description. */
  private matches(o: FixedObligation, tx: Pick<Transaction, "itemName" | "amount">): boolean {
    if (o.source === "credit_limit") return false;
    const merchant = normalizeMerchant(tx.itemName);
    // Utilities change every month: the merchant alone decides
    const close = (tolerance: number) =>
      o.amountMode === "variable" || o.amount <= 0 || Math.abs(tx.amount - o.amount) <= o.amount * tolerance;
    const byPattern = patternsOf(o).some((p) => merchant.includes(p)) && close(0.3);
    const nameText = normalizeMerchant(o.name);
    const byName = nameText.length >= 4 && merchant.includes(nameText) && close(0.15);
    return byPattern || byName;
  }

  /**
   * Links a new card payment to a bill it matches. Such a payment does not reduce the daily limit:
   * the budget had already set the money aside. A variable bill accepts several payments a month
   * (water, gas and electricity); a fixed one only the first.
   */
  private async matchObligation(tx: Transaction): Promise<Transaction | null> {
    const obligations = await this.db.select().from(fixedObligations).where(eq(fixedObligations.userId, tx.userId));
    const key = periodKey(tx.createdAt);
    for (const o of obligations) {
      if (!this.matches(o, tx)) continue;
      if (o.amountMode !== "variable" && (await this.getPaidPeriods(o.id)).has(key)) continue;
      return (await this.linkObligation(tx, o.id, false))?.tx ?? null;
    }
    return null;
  }

  /**
   * Marks a transaction as a payment of a bill. With `learn` (the person chose the bill):
   * - the merchant is remembered, so next months' payments are found automatically;
   * - a payment far from the typed amount turns the bill into a variable one (utilities);
   * - earlier payments to the same merchant are linked too, so the usual amount is known right away.
   */
  public async linkObligation(tx: Transaction, obligationId: number, learn: boolean): Promise<LinkResult | null> {
    const rows = await this.db
      .select()
      .from(fixedObligations)
      .where(and(eq(fixedObligations.id, obligationId), eq(fixedObligations.userId, tx.userId)))
      .limit(1);
    let obligation = rows[0];
    if (!obligation) return null;

    let becameVariable = false;
    if (learn) {
      const differs = obligation.amount > 0 && Math.abs(tx.amount - obligation.amount) > obligation.amount * 0.15;
      const pattern = normalizeMerchant(tx.itemName);
      const patterns = patternsOf(obligation);
      becameVariable = obligation.amountMode !== "variable" && differs;
      [obligation] = await this.db
        .update(fixedObligations)
        .set({
          matchPattern: (patterns.includes(pattern) ? patterns : [...patterns, pattern]).join("\n"),
          ...(becameVariable ? { amountMode: "variable" as const } : {}),
        })
        .where(eq(fixedObligations.id, obligationId))
        .returning();
    }

    const [updated] = await this.db
      .update(transactions)
      .set({ obligationId })
      .where(eq(transactions.id, tx.id))
      .returning();
    await this.recordFixedPayment(obligation, updated);

    let alsoLinked = 0;
    if (learn) {
      // Earlier payments to the same merchant (from the imported history)
      const pattern = normalizeMerchant(tx.itemName);
      const history = await this.db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, tx.userId),
            eq(transactions.kind, "expense"),
            isNull(transactions.obligationId),
            ne(transactions.id, tx.id),
            gte(transactions.createdAt, new Date(Date.now() - 220 * DAY_MS))
          )
        );
      for (const earlier of history) {
        if (!isCounted(earlier) || !normalizeMerchant(earlier.itemName).includes(pattern)) continue;
        if (!this.matches(obligation, earlier)) continue;
        const [linkedTx] = await this.db
          .update(transactions)
          .set({ obligationId })
          .where(eq(transactions.id, earlier.id))
          .returning();
        await this.recordFixedPayment(obligation, linkedTx);
        alsoLinked++;
      }
    }
    return { tx: updated, becameVariable, alsoLinked };
  }

  /** A fixed bill is paid for the month by its first payment; a variable one never "by itself". */
  private async recordFixedPayment(obligation: FixedObligation, tx: Transaction): Promise<void> {
    if (obligation.amountMode === "variable") return;
    await this.db
      .insert(obligationPayments)
      .values({
        obligationId: obligation.id,
        householdId: tx.userId,
        periodKey: periodKey(tx.createdAt),
        transactionId: tx.id,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [obligationPayments.obligationId, obligationPayments.periodKey],
        set: { transactionId: tx.id },
      });
  }

  /** "Not this bill": the payment counts as everyday spending again and the merchant is forgotten. */
  public async unlinkObligation(tx: Transaction): Promise<Transaction> {
    if (!tx.obligationId) return tx;
    const rows = await this.db.select().from(fixedObligations).where(eq(fixedObligations.id, tx.obligationId)).limit(1);
    const obligation = rows[0];
    if (obligation) {
      const merchant = normalizeMerchant(tx.itemName);
      const kept = patternsOf(obligation).filter((p) => !merchant.includes(p));
      await this.db
        .update(fixedObligations)
        .set({ matchPattern: kept.length > 0 ? kept.join("\n") : null })
        .where(eq(fixedObligations.id, obligation.id));
    }
    await this.db.delete(obligationPayments).where(eq(obligationPayments.transactionId, tx.id));
    const [updated] = await this.db
      .update(transactions)
      .set({ obligationId: null })
      .where(eq(transactions.id, tx.id))
      .returning();
    return updated;
  }

  public async setObligationAmountMode(
    householdId: string,
    obligationId: number,
    mode: "fixed" | "variable"
  ): Promise<boolean> {
    const rows = await this.db
      .update(fixedObligations)
      .set({ amountMode: mode })
      .where(and(eq(fixedObligations.id, obligationId), eq(fixedObligations.userId, householdId)))
      .returning();
    return rows.length > 0;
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
      kind === "expense" && tx.direction === "in"
        ? "refund"
        : kind === "income" && tx.direction === "out"
          ? "expense"
          : kind;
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
  /**
   * Cash in hand not yet matched to typed purchases: withdrawals, and with `cashIncome` also money
   * typed in as received outside the cards (only when the budget follows the card balance, where
   * that money is not in the balance yet).
   */
  public async getUnallocatedCash(householdId: string, now = new Date(), cashIncome = false): Promise<number> {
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
      else if (cashIncome && r.kind === "income" && r.source !== "monobank") cash += r.amount;
      else if (r.kind === "refund" && r.category === "cash") cash -= r.amount;
      cash -= r.cashCovered || 0;
    }
    return Math.max(0, cash);
  }
}
