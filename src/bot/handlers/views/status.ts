// Status dashboard, spending analytics, transaction history and undo.
import type { Context } from "grammy";
import type { FinanceService } from "../../../engine/service.js";
import { FinanceEngine } from "../../../engine/finance.js";
import { createStatsKeyboard, createStatusInlineKeyboard } from "../../keyboards.js";
import { ChartService } from "../../../services/charts.js";
import { dialogueManager } from "../../../llm/session.js";
import {
  DATE_LOCALES,
  SupportedLanguage,
  TranslationDictionary,
  escapeMarkdown,
  languageFromTelegram,
  t,
} from "../../../i18n/translations.js";
import { replyNotConfigured } from "./common.js";

export async function showStatus(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  if (userId) dialogueManager.clearSession(userId);
  const telemetry = await financeService.getFinancialTelemetry(userId);

  if (!telemetry) {
    const defaultLang: SupportedLanguage = languageFromTelegram(ctx.from?.language_code);
    await ctx.reply(t(defaultLang, "status_not_setup"), {
      parse_mode: "Markdown",
      reply_markup: createStatusInlineKeyboard(defaultLang),
    });
    return;
  }

  const lang = (telemetry.language as SupportedLanguage) || "en";
  const cur = telemetry.currency;
  const incomeStr = FinanceEngine.formatCents(telemetry.monthlyIncome, cur);
  const obligationsStr = FinanceEngine.formatCents(telemetry.totalFixedObligations, cur);
  const freeStr = FinanceEngine.formatCents(telemetry.freeDisposableIncome, cur);
  const spentPeriodStr = FinanceEngine.formatCents(telemetry.totalSpentInPeriod, cur);
  const remFreeStr = FinanceEngine.formatCents(telemetry.remainingFreeDisposable, cur);
  const dstsStr = FinanceEngine.formatCents(telemetry.dailySafeToSpend, cur);
  const spentTodayStr = FinanceEngine.formatCents(telemetry.todaySpent, cur);
  const remTodayStr = FinanceEngine.formatCents(telemetry.remainingToday, cur);
  const savedStr = FinanceEngine.formatCents(telemetry.totalSavedCapital, cur);

  let schedKey: keyof TranslationDictionary = "sched_monthly";
  if (telemetry.paydayScheduleType === "biweekly") schedKey = "sched_biweekly";
  else if (telemetry.paydayScheduleType === "twice_monthly") schedKey = "sched_twice_monthly";
  else if (telemetry.paydayScheduleType === "last_day") schedKey = "sched_last_day";
  const scheduleName = t(lang, schedKey);

  const nextPaydayFormatted = telemetry.nextPayday.toLocaleDateString(DATE_LOCALES[lang]);
  const streakText =
    telemetry.streakCount > 0 ? t(lang, "status_streak", { count: telemetry.streakCount }) : "";

  const extraIncomeText =
    telemetry.extraIncomesInPeriod > 0
      ? t(lang, "status_extra_income", {
          amount: FinanceEngine.formatCents(telemetry.extraIncomesInPeriod, cur),
        }) + "\n"
      : "";

  let modeLine = "";
  if (telemetry.savingsMode === "moderate") {
    const bufferStr = FinanceEngine.formatCents(telemetry.savingsBufferCents, cur);
    modeLine = t(lang, "status_savings_mode_note", {
      mode: t(lang, "mode_moderate_name"),
      buffer: bufferStr,
    });
  } else if (telemetry.savingsMode === "hardcore") {
    const bufferStr = FinanceEngine.formatCents(telemetry.savingsBufferCents, cur);
    modeLine = t(lang, "status_savings_mode_note", {
      mode: t(lang, "mode_hardcore_name"),
      buffer: bufferStr,
    });
  } else if (telemetry.savingsMode === "custom") {
    const bufferStr = FinanceEngine.formatCents(telemetry.savingsBufferCents, cur);
    modeLine = t(lang, "status_savings_mode_note", {
      mode: t(lang, "mode_custom_name"),
      buffer: bufferStr,
    });
  }

  const weeklyLimitStr = FinanceEngine.formatCents(telemetry.weeklyLimit, cur);
  const weeklySpentStr = FinanceEngine.formatCents(telemetry.weeklySpent, cur);
  const weeklyRemStr = FinanceEngine.formatCents(telemetry.weeklyRemaining, cur);

  const message =
    t(lang, "status_title") + "\n\n" +
    streakText +
    modeLine +
    t(lang, "status_payday_sched", {
      type: scheduleName,
      days: telemetry.daysUntilPayday,
      date: nextPaydayFormatted,
    }) +
    t(lang, "status_daily_headline") + "\n" +
    t(lang, "status_daily_spend_now", {
      remaining: remTodayStr,
      allowance: dstsStr,
    }) + "\n" +
    t(lang, "status_spent_today", { spent: spentTodayStr }) + "\n" +
    t(lang, "status_rem_today", { remaining: remTodayStr }) + "\n\n" +
    t(lang, "status_weekly_headline") + "\n" +
    t(lang, "status_weekly_limit", { limit: weeklyLimitStr }) + "\n" +
    t(lang, "status_weekly_spent", { spent: weeklySpentStr }) + "\n" +
    t(lang, "status_weekly_rem", { remaining: weeklyRemStr }) + "\n\n" +
    t(lang, "status_cycle_headline") + "\n" +
    t(lang, "status_income", { amount: incomeStr }) + "\n" +
    extraIncomeText +
    t(lang, "status_obligations", { amount: obligationsStr }) + "\n" +
    t(lang, "status_free_disposable", { amount: freeStr }) + "\n" +
    t(lang, "status_spent_cycle", { amount: spentPeriodStr }) + "\n" +
    t(lang, "status_available_until_payday", { amount: remFreeStr }) + "\n\n" +
    t(lang, "status_saved_capital", { amount: savedStr });

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(message, {
        parse_mode: "Markdown",
        reply_markup: createStatusInlineKeyboard(lang),
      });
      return;
    } catch (e) {}
  }

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createStatusInlineKeyboard(lang),
  });
}

export async function showStats(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  if (userId) dialogueManager.clearSession(userId);
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const { stats, totalSpent, savedCapitalCents, savedCount } =
    await financeService.getCategoryStatistics(userId);
  const formattedTotal = FinanceEngine.formatCents(totalSpent, profile.currency);

  if (stats.length === 0 && savedCapitalCents === 0) {
    await ctx.reply(t(lang, "stats_empty"), { parse_mode: "Markdown" });
    return;
  }

  let message = "";

  // 1. PRESTIGIOUS SAVED CAPITAL CARD (If user saved money or has reserved cushion)
  const telemetry = await financeService.getFinancialTelemetry(userId);
  const cushionCents = telemetry?.savingsBufferCents || 0;

  if (savedCapitalCents > 0 || cushionCents > 0) {
    const totalCycleSavedCents = savedCapitalCents + cushionCents;
    const formattedSavedTotal = FinanceEngine.formatCents(totalCycleSavedCents, profile.currency);
    const formattedImpulseSaved = FinanceEngine.formatCents(savedCapitalCents, profile.currency);
    const formattedCushion = FinanceEngine.formatCents(cushionCents, profile.currency);

    message += t(lang, "stats_saved_card_title", { amount: formattedSavedTotal }) + "\n";
    if (savedCapitalCents > 0) {
      message += t(lang, "stats_saved_impulses", { amount: formattedImpulseSaved, count: savedCount }) + "\n";
    }
    if (cushionCents > 0) {
      message += t(lang, "stats_saved_buffer", { amount: formattedCushion }) + "\n";
    }
    message += "─────────────────────────\n\n";
  }

  // 2. EXPENSES HEADER
  const header = `${t(lang, "stats_expenses_header")} *${formattedTotal}*\n\n`;
  message += header;

  // 3. DETAILED CATEGORIES BREAKDOWN WITH SAMPLE ITEMS
  for (const s of stats) {
    const meta = FinanceEngine.getCategoryMeta(s.category, lang);
    const formattedAmount = FinanceEngine.formatCents(s.amountCents, profile.currency);
    const bar = FinanceEngine.renderProgressBar(s.percentage, 8);
    const countLabel = t(lang, "stats_purchases_label");

    message += `${meta.icon} *${meta.title}*: ${formattedAmount} (${s.percentage}%)\n`;
    if (s.sampleItems && s.sampleItems.length > 0) {
      message += `   • ${s.sampleItems.join(", ")}\n`;
    }
    message += `   \`[${bar}]\` (${s.count} ${countLabel})\n\n`;
  }

  // 4. GENERATE CHART WITH SAVED CAPITAL SEGMENT
  const chartUrl = ChartService.generateCategoryPieChartUrl(
    stats,
    totalSpent,
    profile.currency,
    lang,
    savedCapitalCents
  );

  if (chartUrl) {
    try {
      if (message.length <= 1024) {
        await ctx.replyWithPhoto(chartUrl, {
          caption: message,
          parse_mode: "Markdown",
          reply_markup: createStatsKeyboard(lang),
        });
        return;
      } else {
        await ctx.replyWithPhoto(chartUrl, {
          caption: header,
          parse_mode: "Markdown",
        });
        await ctx.reply(message, {
          parse_mode: "Markdown",
          reply_markup: createStatsKeyboard(lang),
        });
        return;
      }
    } catch (photoErr) {
      console.warn("Visual chart send failed, falling back to text:", photoErr);
    }
  }

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createStatsKeyboard(lang),
  });
}

export async function showHistory(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  if (userId) dialogueManager.clearSession(userId);
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const txs = await financeService.getRecentTransactions(userId, 10);
  if (txs.length === 0) {
    await ctx.reply(t(lang, "history_empty"), { parse_mode: "Markdown" });
    return;
  }

  let message = t(lang, "history_title") + "\n\n";
  for (const tx of txs) {
    const formatted = FinanceEngine.formatCents(tx.amount, profile.currency);
    let statusIcon = "⏳";
    let statusKey: keyof TranslationDictionary = "history_status_pending";

    if (tx.status === "approved_spent") {
      statusIcon = "✅";
      statusKey = "history_status_purchased";
    } else if (tx.status === "cancelled_saved") {
      statusIcon = "💡";
      statusKey = "history_status_saved";
    } else if (tx.status === "forced_override") {
      statusIcon = "⚠️";
      statusKey = "history_status_overdrive";
    } else if (tx.status === "cancelled_mistake") {
      statusIcon = "↩️";
      statusKey = "history_status_undone";
    }

    message +=
      t(lang, "history_item", {
        icon: statusIcon,
        item: escapeMarkdown(tx.itemName),
        amount: formatted,
        status: t(lang, statusKey),
        date: tx.createdAt.toLocaleDateString(DATE_LOCALES[lang]),
      }) + "\n\n";
  }

  await ctx.reply(message, { parse_mode: "Markdown" });
}

export async function undoLastTransaction(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  if (userId) dialogueManager.clearSession(userId);
  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

  const lastTx = await financeService.getLastActiveTransaction(userId);
  if (!lastTx) {
    await ctx.reply(t(lang, "undo_not_found"));
    return;
  }

  await financeService.undoTransaction(lastTx.id, userId);
  const formatted = FinanceEngine.formatCents(lastTx.amount, profile?.currency || "UAH");

  await ctx.reply(
    t(lang, "undo_success", { amount: formatted, item: escapeMarkdown(lastTx.itemName) }),
    { parse_mode: "Markdown" }
  );
}
