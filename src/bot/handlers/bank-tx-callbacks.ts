// Buttons under card operation messages: teach the bot a category, "not spending",
// "this is a salary" or "this paid the rent". Every answer is remembered for the merchant.
import type { CallbackQueryContext, Context } from "grammy";
import { SETTABLE_KINDS } from "@bublik/core/engine/categories.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { Transaction, TransactionKind } from "@bublik/core/db/schema.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { householdIdOf, memberIdOf } from "../household-context.js";
import {
  PICKABLE_CATEGORIES,
  createBankTxKeyboard,
  createCategoryPickerForTx,
  createDeleteConfirmForTx,
  createKindPickerForTx,
  createObligationPickerForTx,
  formatBankNotification,
} from "../bank_notifications.js";
import { categoryLimitState } from "@bublik/core/engine/reports.js";
import { SupportedLanguage, t } from "@bublik/core/i18n/translations.js";
import { showIncomeOverview } from "./views/status.js";

/** Re-renders the operation message with its current data and the normal buttons. */
async function refreshMessage(ctx: Context, financeService: FinanceService, tx: Transaction, lang: SupportedLanguage) {
  const profile = await financeService.getProfile(tx.userId);
  const members = await financeService.household.getMembers(tx.userId);
  const obligations = await financeService.getFixedObligations(tx.userId);
  const payerName = members.length > 1 ? members.find((m) => m.userId === tx.memberId)?.displayName : null;
  const spending = tx.kind === "expense" || tx.kind === "cash_withdrawal" || tx.kind === "refund";
  const telemetry = spending ? await financeService.getFinancialTelemetry(tx.userId) : null;
  const text = formatBankNotification({
    tx,
    lang,
    currency: profile?.currency || "UAH",
    memberName: payerName,
    telemetry,
    obligationName: tx.obligationId ? obligations.find((o) => o.id === tx.obligationId)?.name : null,
    categoryLimit:
      spending && !tx.obligationId ? await categoryLimitState(financeService, tx.userId, tx.category) : null,
  });
  try {
    await ctx.editMessageText(text, {
      parse_mode: "Markdown",
      reply_markup: createBankTxKeyboard(tx, lang, obligations.length > 0),
    });
  } catch {}
}

export async function handleBankTxCallback(
  ctx: CallbackQueryContext<Context>,
  financeService: FinanceService,
  data: string,
  lang: SupportedLanguage
): Promise<void> {
  const [, action, txIdStr, arg] = data.split(":");
  const txId = parseInt(txIdStr, 10);
  const householdId = householdIdOf(ctx);
  const tx = Number.isFinite(txId) ? await financeService.getTransaction(txId) : null;
  if (!tx || tx.userId !== householdId) {
    await ctx.answerCallbackQuery({ text: t(lang, "tx_not_found") });
    return;
  }
  const bank = financeService.bank;

  switch (action) {
    case "back":
      await ctx.answerCallbackQuery();
      return refreshMessage(ctx, financeService, tx, lang);

    case "cat":
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: createCategoryPickerForTx(tx.id, lang) }).catch(() => {});
      return;

    case "setcat": {
      if (!PICKABLE_CATEGORIES.includes(arg as (typeof PICKABLE_CATEGORIES)[number])) break;
      const count = await bank.setCategory(tx, arg);
      const meta = FinanceEngine.getCategoryMeta(arg, lang);
      await ctx.answerCallbackQuery({ text: t(lang, "tx_category_set", { category: meta.title, count }) });
      return refreshMessage(ctx, financeService, (await financeService.getTransaction(tx.id)) ?? tx, lang);
    }

    case "del":
      await ctx.answerCallbackQuery({ text: t(lang, "tx_delete_confirm"), show_alert: true });
      await ctx.editMessageReplyMarkup({ reply_markup: createDeleteConfirmForTx(tx.id, lang) }).catch(() => {});
      return;

    case "delsure": {
      // Gone for good: a bank operation is remembered as deleted, so the next sync skips it
      await bank.deleteOperation(tx.id, householdId);
      await ctx.answerCallbackQuery({ text: t(lang, "tx_deleted") });
      const text = ctx.callbackQuery.message?.text;
      await ctx
        .editMessageText(
          text ? `<s>${escapeHtml(text)}</s>\n\n${escapeHtml(t(lang, "tx_deleted"))}` : t(lang, "tx_deleted"),
          {
            parse_mode: "HTML",
          }
        )
        .catch(() => {});
      return;
    }

    case "kind":
      await ctx.answerCallbackQuery();
      await ctx.editMessageReplyMarkup({ reply_markup: createKindPickerForTx(tx, lang) }).catch(() => {});
      return;

    case "setkind": {
      if (!SETTABLE_KINDS.includes(arg as TransactionKind)) break;
      const updated = await bank.setKind(tx, arg as TransactionKind);
      const key =
        arg === "transfer" ? "tx_kind_set_transfer" : arg === "savings" ? "tx_kind_set_savings" : "tx_kind_set_back";
      await ctx.answerCallbackQuery({ text: t(lang, key) });
      return refreshMessage(ctx, financeService, updated ?? tx, lang);
    }

    case "sal":
    case "sal2": {
      const members = await financeService.household.getMembers(householdId);
      const receiver = members.find((m) => m.userId === tx.memberId)?.displayName;
      const label = receiver ? t(lang, "salary_label_member", { name: receiver }) : t(lang, "salary_label_default");
      const count = await bank.markSalary(tx, label);
      await ctx.answerCallbackQuery({ text: t(lang, "tx_salary_set", { count }), show_alert: true });
      if (action === "sal2") {
        // Pressed in the income list: show the list again
        await ctx.deleteMessage().catch(() => {});
        return showIncomeOverview(ctx, financeService);
      }
      return refreshMessage(ctx, financeService, (await financeService.getTransaction(tx.id)) ?? tx, lang);
    }

    case "unsal":
      await bank.unmarkSalary(tx);
      await ctx.answerCallbackQuery({ text: t(lang, "tx_salary_unset") });
      return refreshMessage(ctx, financeService, (await financeService.getTransaction(tx.id)) ?? tx, lang);

    case "obl": {
      const obligations = (await financeService.getFixedObligations(householdId)).filter(
        (o) => o.source !== "credit_limit"
      );
      await ctx.answerCallbackQuery();
      await ctx
        .editMessageReplyMarkup({ reply_markup: createObligationPickerForTx(tx.id, obligations, lang) })
        .catch(() => {});
      return;
    }

    case "unobl": {
      const updated = await bank.unlinkObligation(tx);
      await ctx.answerCallbackQuery({ text: t(lang, "tx_obligation_unset") });
      return refreshMessage(ctx, financeService, updated, lang);
    }

    case "setobl": {
      const linked = await bank.linkObligation(tx, parseInt(arg, 10), true);
      if (!linked) break;
      const name =
        (await financeService.getFixedObligations(householdId)).find((o) => o.id === linked.tx.obligationId)?.name ||
        "";
      let text = t(lang, linked.becameVariable ? "tx_obligation_set_variable" : "tx_obligation_set", { name });
      if (linked.alsoLinked > 0) text += " " + t(lang, "tx_obligation_also_linked", { count: linked.alsoLinked });
      await ctx.answerCallbackQuery({ text, show_alert: linked.becameVariable || linked.alsoLinked > 0 });
      return refreshMessage(ctx, financeService, linked.tx, lang);
    }
  }

  // Unknown or stale button
  console.warn(`Ignored bank button "${data}" from ${memberIdOf(ctx)}`);
  await ctx.answerCallbackQuery();
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
