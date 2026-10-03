// Fixed obligations, debts, Monobank loan import and the snowball/avalanche planner.
import { householdIdOf, memberIdOf } from "../../household-context.js";
import { InlineKeyboard, type Context } from "grammy";
import type { FinanceService } from "../../../engine/service.js";
import { FinanceEngine } from "../../../engine/finance.js";
import {
  createDebtsKeyboard,
  createDetectedCreditsKeyboard,
  createMainMenuKeyboard,
  createObligationsKeyboard,
  createSnowballKeyboard,
} from "../../keyboards.js";
import type { DetectedCreditItem } from "../../../services/monobank.js";
import { dialogueManager } from "../../../llm/session.js";
import { SupportedLanguage, escapeMarkdown, t } from "../../../i18n/translations.js";
import { replyNotConfigured } from "./common.js";

export async function showObligations(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const obligations = await financeService.getFixedObligations(userId);
  if (obligations.length === 0) {
    await ctx.reply(t(lang, "obligations_empty"), { reply_markup: createObligationsKeyboard([], lang) });
    return;
  }

  // Paid this month: matched card payments or marked by hand; utilities may be paid in parts
  const withPayments = await financeService.bank.getObligationsWithPayments(userId);
  const state = new Map(withPayments.map((o) => [o.id, o]));
  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const paidNow = (id: number) => state.get(id)?.paidAmounts.get(monthKey) || 0;
  const isPaid = (id: number) => {
    const o = state.get(id);
    if (!o) return false;
    return o.paidPeriods.has(monthKey) || (o.isVariable ? paidNow(id) >= o.expectedAmount : paidNow(id) > 0);
  };
  const hasCards = (await financeService.getMonobankAccounts(userId)).some((a) => !a.isJar);
  const unpaidIds = hasCards
    ? withPayments.filter((o) => o.source !== "credit_limit" && !isPaid(o.id)).map((o) => o.id)
    : [];

  const totalCents = withPayments.reduce((acc, o) => acc + o.expectedAmount, 0);
  const formattedTotal = FinanceEngine.formatCents(totalCents, profile.currency);

  let message = t(lang, "obligations_title", { total: formattedTotal }) + "\n\n";
  for (const o of obligations) {
    const learned = state.get(o.id);
    const amount = learned?.expectedAmount ?? o.amount;
    let formatted = FinanceEngine.formatCents(amount, profile.currency);
    if (learned?.isVariable) {
      formatted = t(lang, "obl_variable_amount", { amount: formatted });
      const partial = paidNow(o.id);
      if (partial > 0 && partial < amount) {
        formatted += ", " + t(lang, "obl_paid_partial", { paid: FinanceEngine.formatCents(partial, profile.currency) });
      }
    }
    const catIcons: Record<string, string> = {
      debt: "💳",
      housing: "🏠",
      utilities: "💡",
      sub: "📱",
    };
    const icon = catIcons[o.category] || "📌";
    const dayLabel = t(lang, "obligations_day_label", { day: o.dueDayOfMonth });
    const paidMark = !hasCards || o.source === "credit_limit" ? "" : unpaidIds.includes(o.id) ? " ⏳" : " ✅";
    message += `${icon} *${escapeMarkdown(o.name)}*: ${formatted} (${dayLabel})${paidMark}\n`;
  }
  if (hasCards) message += "\n" + t(lang, "obligations_paid_legend");

  message += "\n" + t(lang, "obligations_delete_hint");

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createObligationsKeyboard(obligations, lang, unpaidIds),
  });
}

export async function showDebts(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const obligations = await financeService.getFixedObligations(userId);
  const debts = obligations.filter((o) => o.category === "debt");

  if (debts.length === 0) {
    await ctx.reply(t(lang, "debts_none"), {
      parse_mode: "Markdown",
      reply_markup: createDebtsKeyboard([], lang),
    });
    return;
  }

  const totalDebtMin = debts.reduce((acc, d) => acc + d.amount, 0);
  const formattedTotal = FinanceEngine.formatCents(totalDebtMin, profile.currency);

  let message = t(lang, "debts_title", { total: formattedTotal }) + "\n";

  for (const d of debts) {
    message +=
      t(lang, "debts_item", {
        name: escapeMarkdown(d.name),
        amount: FinanceEngine.formatCents(d.amount, profile.currency),
        day: d.dueDayOfMonth,
      }) + "\n";
  }

  message += "\n" + t(lang, "debts_footer");

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createDebtsKeyboard(debts, lang),
  });
}

// In-memory cache for detected credits during user session
export const detectedCreditsCache = new Map<string, DetectedCreditItem[]>();

export async function showDetectedCreditsMenu(
  ctx: Context,
  financeService: FinanceService
) {
  const userId = householdIdOf(ctx);
  if (!userId) return;

  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";

  const accounts = await financeService.getMonobankAccounts(userId);
  if (accounts.length === 0) {
    await ctx.reply(t(lang, "debts_no_mono_cards"), {
      parse_mode: "Markdown",
      reply_markup: new InlineKeyboard()
        .text(t(lang, "mono_btn_add"), "mono:add")
        .row()
        .text(t(lang, "btn_back_debts"), "menu:debts"),
    });
    return;
  }

  const scanWait = await ctx.reply(t(lang, "debts_scanning"), { parse_mode: "Markdown" });

  try {
    const detected = await financeService.scanUserMonobankCredits(userId);
    detectedCreditsCache.set(userId, detected);

    if (scanWait) {
      await ctx.api.deleteMessage(ctx.chat!.id, scanWait.message_id).catch(() => {});
    }

    if (detected.length === 0) {
      await ctx.reply(t(lang, "debts_scan_empty"), {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().text(t(lang, "btn_back_debts"), "menu:debts"),
      });
      return;
    }

    let msg = `${t(lang, "debts_scan_title")}\n\n${t(lang, "debts_scan_desc")}\n\n`;

    for (let i = 0; i < detected.length; i++) {
      const item = detected[i];
      const amountStr = FinanceEngine.formatCents(item.monthlyAmountCents, profile.currency);
      const cardStr = item.cardLabel ? ` [${item.cardLabel.replace(/([*_`\[])/g, "\\$1")}]` : "";
      const statusIcon = item.isAlreadyImported ? "✓" : "💳";
      const cleanName = item.name.replace(/([*_`\[])/g, "\\$1");

      msg += `${statusIcon} *${cleanName}*${cardStr}\n`;
      msg += t(lang, "debts_scan_monthly", { amount: amountStr }) + "\n";

      if (item.totalBalanceCents) {
        const balStr = FinanceEngine.formatCents(item.totalBalanceCents, profile.currency);
        msg += t(lang, "debts_scan_total", { amount: balStr }) + "\n";
      }

      if (item.isEarlyPayment) {
        msg += `• _${t(lang, "debts_early_payment_hint", { date: item.lastPaymentDate })}_\n`;
        if (item.suggestedDueDay) {
          msg += t(lang, "debts_scan_suggested_day", { day: item.suggestedDueDay }) + "\n";
        }
      } else {
        msg += t(lang, "debts_scan_due_day", { day: item.dueDayOfMonth }) + "\n";
      }
      msg += "\n";
    }

    await ctx.reply(msg, {
      parse_mode: "Markdown",
      reply_markup: createDetectedCreditsKeyboard(detected, lang),
    });
  } catch (err: any) {
    if (scanWait) {
      await ctx.api.deleteMessage(ctx.chat!.id, scanWait.message_id).catch(() => {});
    }
    const errText = err?.message?.includes("429")
      ? t(lang, "mono_rate_limit")
      : t(lang, "error_generic", { error: err?.message || String(err) });
    await ctx.reply(errText, {
      reply_markup: new InlineKeyboard().text(t(lang, "btn_back_debts"), "menu:debts"),
    });
  }
}

export async function showDebtSnowball(
  ctx: Context,
  financeService: FinanceService,
  strategy: "snowball" | "avalanche" = "snowball"
) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const plan = await financeService.getDebtSnowballPlan(userId, strategy);

  if (!plan || plan.debts.length === 0) {
    await ctx.reply(t(lang, "snowball_no_debts"), {
      parse_mode: "Markdown",
      reply_markup: createMainMenuKeyboard(lang),
    });
    return;
  }

  const stratLabel =
    strategy === "snowball"
      ? t(lang, "debts_strat_snowball")
      : t(lang, "debts_strat_avalanche");

  let msg = `${t(lang, "debts_snowball_title", { strategy: stratLabel })}\n\n`;
  msg += `${t(lang, "debts_snowball_desc")}\n`;

  for (const m of plan.milestones) {
    msg +=
      t(lang, "debts_milestone_item", {
        step: m.step,
        name: m.debtName,
        freed: FinanceEngine.formatCents(m.monthlyFreedCents, profile.currency),
        dailyBoost: FinanceEngine.formatCents(m.dailyBudgetBoostCents, profile.currency),
        cumulativeFreed: FinanceEngine.formatCents(
          m.cumulativeFreedMonthlyCents,
          profile.currency
        ),
        newDisposable: FinanceEngine.formatCents(
          m.newMonthlyDisposableCents,
          profile.currency
        ),
      }) + "\n";
  }

  msg += `${t(lang, "debts_freedom_title")}\n`;
  msg += `${t(lang, "debts_freedom_body", {
    monthly: FinanceEngine.formatCents(plan.fullPayoffMonthlyBoostCents, profile.currency),
    daily: FinanceEngine.formatCents(plan.fullPayoffDailyBoostCents, profile.currency),
    percent: plan.disposableIncomeJumpPercent,
  })}\n\n`;

  msg += `${t(lang, "debts_acceleration_title")}\n`;
  msg += `${t(lang, "debts_acceleration_body", {
    moderate: FinanceEngine.formatCents(
      plan.accelerationSavingsCents.moderateMode,
      profile.currency
    ),
    hardcore: FinanceEngine.formatCents(
      plan.accelerationSavingsCents.hardcoreMode,
      profile.currency
    ),
  })}\n`;

  await ctx.reply(msg, {
    parse_mode: "Markdown",
    reply_markup: createSnowballKeyboard(lang, strategy),
  });
}
