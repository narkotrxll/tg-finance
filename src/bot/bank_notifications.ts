// Messages about card operations and the buttons that teach the bot ("this is a salary",
// "not spending", another category).
import { InlineKeyboard } from "grammy";
import type { Transaction } from "@bublik/core/db/schema.js";
import type { FinancialTelemetry } from "@bublik/core/engine/types.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { SupportedLanguage, escapeMarkdown, t } from "@bublik/core/i18n/translations.js";
import { miniAppUrl } from "./webapp-link.js";

import { PICKABLE_CATEGORIES } from "@bublik/core/engine/categories.js";
export { PICKABLE_CATEGORIES };

export interface BankNotificationInput {
  tx: Transaction;
  lang: SupportedLanguage;
  currency: string;
  /** Who paid, shown when the household has more than one member. */
  memberName?: string | null;
  telemetry?: FinancialTelemetry | null;
  obligationName?: string | null;
  categoryLimit?: { spent: number; limit: number } | null;
}

export function formatBankNotification(input: BankNotificationInput): string {
  const { tx, lang, currency, telemetry } = input;
  const amount = FinanceEngine.formatCents(tx.amount, currency);
  const merchant = escapeMarkdown(tx.itemName);
  const card = escapeMarkdown(tx.cardLabel || "");
  const who = input.memberName ? ` · ${escapeMarkdown(input.memberName)}` : "";
  const lines: string[] = [];

  if (tx.kind === "income") {
    lines.push(t(lang, tx.isSalary ? "bank_notify_salary" : "bank_notify_income", { amount, merchant }));
    lines.push(`${card}${who}`);
    return lines.join("\n");
  }
  if (tx.kind === "savings") {
    const key = tx.direction === "out" ? "bank_notify_savings_out" : "bank_notify_savings_in";
    lines.push(t(lang, key, { amount, merchant }));
    lines.push(`${card}${who}`);
    return lines.join("\n");
  }

  if (tx.kind === "refund") {
    lines.push(t(lang, "bank_notify_refund", { amount, merchant }));
  } else if (tx.kind === "cash_withdrawal") {
    lines.push(t(lang, "bank_notify_cash", { amount }));
  } else {
    lines.push(t(lang, "bank_notify_expense", { amount, merchant }));
  }
  const category = FinanceEngine.getCategoryMeta(tx.kind === "cash_withdrawal" ? "cash" : tx.category, lang);
  lines.push(`${category.icon} ${category.title} · ${card}${who}`);

  if (input.obligationName) {
    lines.push(t(lang, "bank_notify_obligation", { name: escapeMarkdown(input.obligationName) }));
  }
  if (input.categoryLimit && tx.kind !== "cash_withdrawal") {
    const { spent, limit } = input.categoryLimit;
    const values = {
      category: category.title,
      spent: FinanceEngine.formatCents(spent, currency),
      limit: FinanceEngine.formatCents(limit, currency),
      over: FinanceEngine.formatCents(spent - limit, currency),
    };
    lines.push(t(lang, spent > limit ? "bank_notify_category_over" : "bank_notify_category_limit", values));
  }

  if (telemetry) {
    lines.push("━━━━━━━━━━━━━━━━━━");
    const over = telemetry.todaySpent - telemetry.dailySafeToSpend;
    if (over > 0 && tx.kind !== "refund") {
      lines.push(t(lang, "bank_notify_over_limit", { over: FinanceEngine.formatCents(over, currency) }));
    } else {
      lines.push(
        t(lang, "bank_notify_remaining", {
          remaining: FinanceEngine.formatCents(telemetry.remainingToday, currency),
          limit: FinanceEngine.formatCents(telemetry.dailySafeToSpend, currency),
        })
      );
    }
  }
  return lines.join("\n");
}

/** Buttons under a card operation message (plus "open in the app" when the Mini App is available). */
export function createBankTxKeyboard(
  tx: Transaction,
  lang: SupportedLanguage,
  hasObligations: boolean
): InlineKeyboard {
  const kb = createBankTxActions(tx, lang, hasObligations);
  const url = miniAppUrl(`tx=${tx.id}`);
  return url ? kb.row().webApp(t(lang, "btn_open_app"), url) : kb;
}

function createBankTxActions(tx: Transaction, lang: SupportedLanguage, hasObligations: boolean): InlineKeyboard {
  return createBankTxKindActions(tx, lang, hasObligations).row().text(t(lang, "btn_tx_delete"), `btx:del:${tx.id}`);
}

/** Asked once before an operation is deleted for good. */
export function createDeleteConfirmForTx(txId: number, lang: SupportedLanguage): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "btn_tx_delete_sure"), `btx:delsure:${txId}`)
    .row()
    .text(t(lang, "btn_back"), `btx:back:${txId}`);
}

function createBankTxKindActions(tx: Transaction, lang: SupportedLanguage, hasObligations: boolean): InlineKeyboard {
  const kb = new InlineKeyboard();
  if (tx.kind === "income") {
    if (tx.isSalary) {
      kb.text(t(lang, "btn_tx_not_salary"), `btx:unsal:${tx.id}`);
    } else {
      kb.text(t(lang, "btn_tx_salary"), `btx:sal:${tx.id}`);
    }
    return kb.row().text(t(lang, "btn_tx_not_income"), `btx:kind:${tx.id}`);
  }
  if (tx.kind === "expense" || tx.kind === "refund") {
    kb.text(t(lang, "btn_tx_category"), `btx:cat:${tx.id}`).text(t(lang, "btn_tx_not_spending"), `btx:kind:${tx.id}`);
    if (hasObligations && tx.kind === "expense" && !tx.obligationId) {
      kb.row().text(t(lang, "btn_tx_obligation"), `btx:obl:${tx.id}`);
    }
    if (tx.obligationId) {
      kb.row().text(t(lang, "btn_tx_not_obligation"), `btx:unobl:${tx.id}`);
    }
    return kb;
  }
  // transfers, savings, cash: only "this is actually spending"
  return kb.text(t(lang, "btn_tx_kind_change"), `btx:kind:${tx.id}`);
}

export function createCategoryPickerForTx(txId: number, lang: SupportedLanguage): InlineKeyboard {
  const kb = new InlineKeyboard();
  PICKABLE_CATEGORIES.forEach((cat, i) => {
    const meta = FinanceEngine.getCategoryMeta(cat, lang);
    kb.text(`${meta.icon} ${meta.title}`, `btx:setcat:${txId}:${cat}`);
    if (i % 2 === 1) kb.row();
  });
  return kb.row().text(t(lang, "btn_back"), `btx:back:${txId}`);
}

export function createKindPickerForTx(tx: Transaction, lang: SupportedLanguage): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(t(lang, "btn_tx_transfer_ours"), `btx:setkind:${tx.id}:transfer`)
    .row()
    .text(t(lang, "btn_tx_savings"), `btx:setkind:${tx.id}:savings`)
    .row();
  if (tx.kind !== "expense" && tx.kind !== "refund") {
    kb.text(
      t(lang, tx.direction === "out" ? "btn_tx_is_expense" : "btn_tx_is_income"),
      `btx:setkind:${tx.id}:${tx.direction === "out" ? "expense" : "income"}`
    ).row();
  }
  return kb.text(t(lang, "btn_back"), `btx:back:${tx.id}`);
}

export function createObligationPickerForTx(
  txId: number,
  obligations: Array<{ id: number; name: string }>,
  lang: SupportedLanguage
): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const o of obligations.slice(0, 12)) {
    kb.text(`📌 ${o.name}`, `btx:setobl:${txId}:${o.id}`).row();
  }
  return kb.text(t(lang, "btn_back"), `btx:back:${txId}`);
}
