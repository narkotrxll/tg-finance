/**
 * The operations feed and what a person can do with one operation: add a cash purchase, change
 * the category or kind, delete a typed one. The rules are the bot's and the Mini App's, from the core.
 */
import { PICKABLE_CATEGORIES } from "@bublik/core/engine/categories.js";
import type { Transaction } from "@bublik/core/db/schema.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { spendingAmount } from "@bublik/core/engine/ledger.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import type {
  AddOperationInput,
  AddOperationResult,
  Language,
  Operation,
  OperationListInput,
  OperationPage,
  UpdateOperationInput,
  UpdateOperationResult,
} from "@shared/domain";
import { AddOperationInputSchema, OperationListInputSchema, UpdateOperationInputSchema } from "@shared/domain";
import { AppException } from "@shared/errors";
import { impulseCheck, toPendingPurchase } from "./impulse";

const isPickable = (category: string) => (PICKABLE_CATEGORIES as readonly string[]).includes(category);

export function toOperation(tx: Transaction, language: Language): Operation {
  const category = tx.kind === "cash_withdrawal" ? "cash" : tx.category;
  return {
    id: tx.id,
    date: tx.createdAt.toISOString(),
    title: tx.itemName,
    category,
    categoryTitle: FinanceEngine.getCategoryMeta(category, language as SupportedLanguage).title,
    kind: tx.kind,
    direction: tx.direction,
    amount: tx.amount,
    spending: spendingAmount(tx),
    fromBank: tx.source === "monobank",
    card: tx.cardLabel,
    isHold: tx.isHold,
    billId: tx.obligationId,
    isSalary: tx.isSalary,
  };
}

async function household(finance: FinanceService): Promise<string> {
  const [profile] = await finance.getAllProfiles();
  if (!profile) throw new AppException("noBudget", "There is no budget yet.");
  return profile.userId;
}

async function ownTransaction(finance: FinanceService, id: number): Promise<Transaction> {
  const tx = await finance.getTransaction(id);
  if (!tx || tx.userId !== (await household(finance))) throw new AppException("notFound", "No such operation.");
  return tx;
}

export async function listOperations(
  finance: FinanceService,
  raw: OperationListInput,
  language: Language
): Promise<OperationPage> {
  const input = OperationListInputSchema.parse(raw);
  const lang = language as SupportedLanguage;
  const categories = PICKABLE_CATEGORIES.map((key) => ({ key, title: FinanceEngine.getCategoryMeta(key, lang).title }));
  const [profile] = await finance.getAllProfiles();
  if (!profile) return { items: [], hasMore: false, categories, bills: [] };
  // One extra row tells whether another page exists.
  const rows = await finance.listTransactions(profile.userId, {
    offset: input.offset,
    limit: input.limit + 1,
    filter: input.filter,
    query: input.query || null,
    hideCancelled: true,
  });
  return {
    items: rows.slice(0, input.limit).map((tx) => toOperation(tx, language)),
    hasMore: rows.length > input.limit,
    categories,
    bills: (await finance.getFixedObligations(profile.userId))
      .filter((o) => o.source !== "credit_limit")
      .map((o) => ({ id: o.id, name: o.name })),
  };
}

/** A purchase typed by hand. A card payment with the same amount just before is probably the same one. */
export async function addOperation(
  finance: FinanceService,
  raw: AddOperationInput,
  language: Language,
  checkImpulse = false
): Promise<AddOperationResult> {
  const input = AddOperationInputSchema.parse(raw);
  const userId = await household(finance);
  if (input.income) {
    const income = await finance.recordTypedIncome({ userId, amountCents: input.amountCents, title: input.title });
    return { status: "added", operation: toOperation(income, language) };
  }
  if (!input.force) {
    const duplicate = await finance.findRecentCardPayment(userId, input.amountCents);
    if (duplicate) return { status: "duplicate", duplicate: toOperation(duplicate, language) };
  }
  if (checkImpulse && input.impulse === undefined) {
    const check = await impulseCheck(finance, userId, input.amountCents);
    if (check) return { status: "overLimit", check };
  }
  const pending = await finance.createPendingTransaction({
    userId,
    amountCents: input.amountCents,
    itemName: input.title,
    category: isPickable(input.category) ? input.category : "general",
  });
  switch (input.impulse) {
    case "wait":
      return { status: "waiting", purchase: toPendingPurchase(pending, language) };
    case "skip":
      await finance.cancelTransactionAndSave(pending.id);
      return { status: "skipped", amount: pending.amount };
    case "buy": {
      const bought = await finance.overrideImpulseTransaction(pending.id);
      return { status: "added", operation: toOperation(bought ?? pending, language) };
    }
    default: {
      const approved = await finance.approveTransaction(pending.id);
      return { status: "added", operation: toOperation(approved ?? pending, language) };
    }
  }
}

/**
 * For a bank operation the new category is remembered for the merchant and applied to its other
 * operations too (`affected` says how many); a typed purchase changes alone. Linking a card
 * payment to a bill teaches the budget the merchant, as in the Mini App.
 */
export async function updateOperation(
  finance: FinanceService,
  raw: UpdateOperationInput,
  language: Language
): Promise<UpdateOperationResult> {
  const input = UpdateOperationInputSchema.parse(raw);
  let tx = await ownTransaction(finance, input.id);
  let affected = 1;
  if (input.kind !== undefined) {
    await finance.bank.setKind(tx, input.kind);
    tx = await ownTransaction(finance, input.id);
  }
  if (input.category !== undefined) {
    if (!isPickable(input.category)) throw new AppException("invalidInput", "Unknown category.");
    if (tx.source === "monobank") affected = await finance.bank.setCategory(tx, input.category);
    else await finance.updateTransactionCategory(tx.id, tx.userId, input.category);
    tx = await ownTransaction(finance, input.id);
  }
  let link: UpdateOperationResult["link"] = null;
  if (input.billId !== undefined) {
    if (tx.source !== "monobank") throw new AppException("invalidInput", "Only card payments are linked to bills.");
    if (input.billId === null) {
      await finance.bank.unlinkObligation(tx);
    } else {
      const linked = await finance.bank.linkObligation(tx, input.billId, true);
      if (!linked) throw new AppException("notFound", "No such bill.");
      link = { becameVariable: linked.becameVariable, alsoLinked: linked.alsoLinked };
    }
    tx = await ownTransaction(finance, input.id);
  }
  if (input.isSalary !== undefined && input.isSalary !== tx.isSalary) {
    if (tx.source !== "monobank" || tx.direction !== "in") {
      throw new AppException("invalidInput", "Only money coming in to a card is a salary.");
    }
    if (input.isSalary) affected = await finance.bank.markSalary(tx, tx.counterName || tx.itemName);
    else await finance.bank.unmarkSalary(tx);
    tx = await ownTransaction(finance, input.id);
  }
  return { operation: toOperation(tx, language), affected, link };
}

export async function deleteOperation(finance: FinanceService, id: number): Promise<void> {
  const tx = await ownTransaction(finance, id);
  if (tx.source === "monobank") throw new AppException("bankOperation", "Bank operations cannot be deleted.");
  if (!(await finance.undoTransaction(tx.id, tx.userId))) {
    throw new AppException("notFound", "This operation is already deleted.");
  }
}
