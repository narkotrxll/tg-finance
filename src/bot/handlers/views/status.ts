// Status dashboard, spending analytics, transaction history and undo.
import { householdIdOf, memberIdOf } from "../../household-context.js";
import { InlineKeyboard, InputFile, type Context } from "grammy";
import type { FinancialTelemetry } from "@bublik/core/engine/types.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { createStatsKeyboard, createStatusInlineKeyboard } from "../../keyboards.js";
import { ChartService } from "../../../services/charts.js";
import { formatSyncAgo } from "./monobank.js";
import { dialogueManager } from "../../../llm/session.js";
import {
  DATE_LOCALES,
  SupportedLanguage,
  TranslationDictionary,
  escapeMarkdown,
  languageFromTelegram,
  t,
} from "@bublik/core/i18n/translations.js";
import { replyNotConfigured } from "./common.js";
import { miniAppUrl } from "../../webapp-link.js";

/** With a webhook cards are re-read twice an hour; older than this means the bank has not answered. */
const STALE_DATA_MS = 2 * 60 * 60_000;

export async function showStatus(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const telemetry = await financeService.getFinancialTelemetry(userId);

  if (!telemetry) {
    await replyNotConfigured(ctx);
    return;
  }
  if (telemetry.budgetMode === "balance") {
    return showBalanceStatus(ctx, financeService, telemetry);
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
  const streakText = telemetry.streakCount > 0 ? t(lang, "status_streak", { count: telemetry.streakCount }) : "";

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
    t(lang, "status_title") +
    "\n\n" +
    streakText +
    modeLine +
    t(lang, "status_payday_sched", {
      type: scheduleName,
      days: telemetry.daysUntilPayday,
      date: nextPaydayFormatted,
    }) +
    t(lang, "status_daily_headline") +
    "\n" +
    t(lang, "status_daily_spend_now", {
      remaining: remTodayStr,
      allowance: dstsStr,
    }) +
    "\n" +
    t(lang, "status_spent_today", { spent: spentTodayStr }) +
    "\n" +
    t(lang, "status_rem_today", { remaining: remTodayStr }) +
    "\n\n" +
    t(lang, "status_weekly_headline") +
    "\n" +
    t(lang, "status_weekly_limit", { limit: weeklyLimitStr }) +
    "\n" +
    t(lang, "status_weekly_spent", { spent: weeklySpentStr }) +
    "\n" +
    t(lang, "status_weekly_rem", { remaining: weeklyRemStr }) +
    "\n\n" +
    t(lang, "status_cycle_headline") +
    "\n" +
    t(lang, "status_income", { amount: incomeStr }) +
    "\n" +
    extraIncomeText +
    t(lang, "status_obligations", { amount: obligationsStr }) +
    "\n" +
    t(lang, "status_free_disposable", { amount: freeStr }) +
    "\n" +
    t(lang, "status_spent_cycle", { amount: spentPeriodStr }) +
    "\n" +
    t(lang, "status_available_until_payday", { amount: remFreeStr }) +
    "\n" +
    (telemetry.shortfall > 0
      ? t(lang, "status_shortfall", { amount: FinanceEngine.formatCents(telemetry.shortfall, cur) }) + "\n"
      : "") +
    "\n" +
    t(lang, "status_saved_capital", { amount: savedStr });

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(message, {
        parse_mode: "Markdown",
        reply_markup: createStatusInlineKeyboard(lang),
      });
      return;
    } catch {}
  }

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createStatusInlineKeyboard(lang),
  });
}

/** Dashboard when the limit follows the real money on the cards. */
async function showBalanceStatus(ctx: Context, financeService: FinanceService, telemetry: FinancialTelemetry) {
  const userId = householdIdOf(ctx);
  const lang = telemetry.language;
  const cur = telemetry.currency;
  const bank = telemetry.bank!;
  const fmt = (cents: number) => FinanceEngine.formatCents(cents, cur);
  const dateFmt = (d: Date) => d.toLocaleDateString(DATE_LOCALES[lang], { day: "numeric", month: "long" });

  const lines: string[] = [t(lang, "status_title"), ""];
  if (telemetry.streakCount > 0) lines.push(t(lang, "status_streak", { count: telemetry.streakCount }).trim());

  lines.push(
    t(lang, "bstatus_today", { remaining: fmt(telemetry.remainingToday), limit: fmt(telemetry.dailySafeToSpend) })
  );
  const over = telemetry.todaySpent - telemetry.dailySafeToSpend;
  let spentLine = t(lang, "bstatus_spent_today", { spent: fmt(telemetry.todaySpent) });
  const members = await financeService.household.getMembers(userId);
  if (members.length > 1 && telemetry.spentTodayByMember) {
    const parts = members
      .map((m) => `${escapeMarkdown(m.displayName || "—")} ${fmt(telemetry.spentTodayByMember![m.userId] || 0)}`)
      .join(" · ");
    spentLine += ` (${parts})`;
  }
  lines.push(spentLine);
  if (over > 0) lines.push(t(lang, "bstatus_over", { over: fmt(over) }));
  lines.push("");

  lines.push(
    t(lang, "bstatus_until", {
      date: dateFmt(telemetry.nextPayday),
      label: escapeMarkdown(bank.bindingLabel || t(lang, "payday_label")),
      days: telemetry.daysUntilPayday,
    })
  );
  lines.push(t(lang, "bstatus_week", { spent: fmt(telemetry.weeklySpent), limit: fmt(telemetry.weeklyLimit) }));
  lines.push("");

  lines.push(t(lang, "bstatus_on_cards", { amount: fmt(bank.availableOnCards) }));
  const bindingTime = telemetry.nextPayday.getTime();
  const reserved = bank.upcomingObligations.filter((o) => o.date.getTime() < bindingTime);
  if (reserved.length > 0) {
    lines.push(t(lang, "bstatus_reserved_bills", { amount: fmt(bank.reservedObligations) }));
    for (const o of reserved.slice(0, 6)) {
      const when = o.overdue ? t(lang, "bstatus_bill_overdue") : dateFmt(o.date);
      lines.push(`   • ${escapeMarkdown(o.label)} — ${fmt(o.amount)} (${when})`);
    }
  }
  if (bank.savingsReserve > 0) {
    lines.push(t(lang, "bstatus_savings_reserve", { amount: fmt(bank.savingsReserve) }));
  }
  const incomesBefore = bank.upcomingIncomes.filter((e) => e.date.getTime() < bindingTime && e.amount > 0);
  for (const income of incomesBefore) {
    lines.push(
      t(lang, "bstatus_income_expected", {
        label: escapeMarkdown(income.label),
        amount: fmt(income.amount),
        date: dateFmt(income.date),
      })
    );
  }
  if (telemetry.shortfall > 0) {
    lines.push(t(lang, "bstatus_short", { amount: fmt(telemetry.shortfall) }));
  } else {
    lines.push(t(lang, "bstatus_free", { amount: fmt(Math.max(0, telemetry.freeDisposableIncome)) }));
  }
  if (telemetry.savingsBufferCents > 0) {
    lines.push(t(lang, "bstatus_buffer", { amount: fmt(telemetry.savingsBufferCents) }));
  }
  if (bank.unallocatedCash > 0) {
    lines.push(t(lang, "bstatus_cash", { amount: fmt(bank.unallocatedCash) }));
  }
  const updatedAt = bank.dataUpdatedAt?.getTime();
  if (updatedAt && Date.now() - updatedAt >= STALE_DATA_MS) {
    lines.push("", t(lang, "bstatus_stale", { ago: formatSyncAgo(Math.floor(updatedAt / 1000), lang) }));
  }
  if (!bank.salaryRecognized) {
    lines.push("", t(lang, "bstatus_salary_hint"));
  }

  const kb = new InlineKeyboard();
  for (const o of reserved.filter((x) => x.overdue && x.id).slice(0, 3)) {
    kb.text(t(lang, "obl_btn_mark_paid", { name: o.label }), `obl:paid:${o.id}`).row();
  }
  kb.text(t(lang, "menu_analytics"), "menu:stats")
    .text(t(lang, "menu_goals"), "menu:goals")
    .row()
    .text(t(lang, "bstatus_btn_bills"), "menu:obligations")
    .text(t(lang, "menu_monobank"), "menu:monobank")
    .row()
    .text(t(lang, "btn_refresh"), "menu:status");
  const appUrl = miniAppUrl();
  if (appUrl) kb.row().webApp(t(lang, "btn_open_app"), appUrl);

  const message = lines.join("\n");
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(message, { parse_mode: "Markdown", reply_markup: kb });
      return;
    } catch {}
  }
  await ctx.reply(message, { parse_mode: "Markdown", reply_markup: kb });
}

export async function showStats(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const { stats, totalSpent, savedCapitalCents, savedCount, byMember } =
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

  // Who spent how much, when the budget is shared
  const members = await financeService.household.getMembers(userId);
  if (members.length > 1) {
    const parts = members
      .map(
        (m) =>
          `${escapeMarkdown(m.displayName || "—")}: ${FinanceEngine.formatCents(byMember[m.userId] || 0, profile.currency)}`
      )
      .join(" · ");
    message += `👥 ${parts}\n\n`;
  }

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
  let chartPng: Buffer | null = null;
  try {
    chartPng = ChartService.renderCategoryChartPng(stats, totalSpent, profile.currency, lang, savedCapitalCents);
  } catch (renderErr) {
    console.warn("Chart rendering failed, sending text only:", renderErr);
  }

  if (chartPng) {
    const chartFile = new InputFile(chartPng, "spending.png");
    try {
      if (message.length <= 1024) {
        await ctx.replyWithPhoto(chartFile, {
          caption: message,
          parse_mode: "Markdown",
          reply_markup: createStatsKeyboard(lang),
        });
        return;
      } else {
        await ctx.replyWithPhoto(chartFile, {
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
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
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

  const names = await financeService.household.getMemberNames(userId);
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

    // Card operations: show what kind of movement it was instead of the approval status
    if (tx.source === "monobank" && tx.status === "approved_spent") {
      const kindView: Record<string, [string, keyof TranslationDictionary]> = {
        expense: ["💳", "history_kind_expense"],
        refund: ["↩️", "history_kind_refund"],
        income: [tx.isSalary ? "💼" : "💰", tx.isSalary ? "history_kind_salary" : "history_kind_income"],
        transfer: ["🔁", "history_kind_transfer"],
        savings: ["🫙", "history_kind_savings"],
        cash_withdrawal: ["🏧", "history_kind_cash"],
      };
      [statusIcon, statusKey] = kindView[tx.kind] || kindView.expense;
    }
    const who =
      names.size > 1 && tx.memberId && names.get(tx.memberId) ? ` · ${escapeMarkdown(names.get(tx.memberId)!)}` : "";

    message +=
      t(lang, "history_item", {
        icon: statusIcon,
        item: escapeMarkdown(tx.itemName),
        amount: formatted,
        status: t(lang, statusKey) + who,
        date: tx.createdAt.toLocaleDateString(DATE_LOCALES[lang]),
      }) + "\n\n";
  }

  await ctx.reply(message, { parse_mode: "Markdown" });
}

export async function undoLastTransaction(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

  const lastTx = await financeService.getLastActiveTransaction(userId);
  if (!lastTx) {
    await ctx.reply(t(lang, "undo_not_found"));
    return;
  }

  await financeService.undoTransaction(lastTx.id, userId);
  const formatted = FinanceEngine.formatCents(lastTx.amount, profile?.currency || "UAH");

  await ctx.reply(t(lang, "undo_success", { amount: formatted, item: escapeMarkdown(lastTx.itemName) }), {
    parse_mode: "Markdown",
  });
}

/**
 * "Income" button when cards are linked: incomes arrive by themselves, this shows them
 * and lets you mark the salary (the budget then plans until the next one).
 */
export async function showIncomeOverview(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }
  const lang = (profile.language as SupportedLanguage) || "en";
  const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
  const incomes = (await financeService.getRecentTransactions(userId, 200)).filter(
    (tx) => tx.kind === "income" && tx.status === "approved_spent" && tx.createdAt >= since
  );
  const names = await financeService.household.getMemberNames(userId);

  let message = t(lang, "income_overview_title") + "\n\n";
  if (incomes.length === 0) {
    message += t(lang, "income_overview_empty");
  } else {
    for (const tx of incomes.slice(0, 12)) {
      const who =
        names.size > 1 && tx.memberId && names.get(tx.memberId) ? ` · ${escapeMarkdown(names.get(tx.memberId)!)}` : "";
      message += `${tx.isSalary ? "💼" : "💰"} ${escapeMarkdown(tx.itemName)} — *${FinanceEngine.formatCents(tx.amount, profile.currency)}* (${tx.createdAt.toLocaleDateString(DATE_LOCALES[lang])}${who})\n`;
    }
    message += "\n" + t(lang, "income_overview_hint");
  }

  const kb = new InlineKeyboard();
  for (const tx of incomes.filter((x) => !x.isSalary).slice(0, 5)) {
    kb.text(
      t(lang, "income_btn_mark_salary", {
        name: tx.itemName.slice(0, 24),
        amount: FinanceEngine.formatCents(tx.amount, profile.currency),
      }),
      `btx:sal2:${tx.id}`
    ).row();
  }
  kb.text(t(lang, "settings_back_status"), "menu:status");
  await ctx.reply(message, { parse_mode: "Markdown", reply_markup: kb });
}
