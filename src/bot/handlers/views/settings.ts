// Settings, language and savings-mode screens.
import { householdIdOf, memberIdOf } from "../../household-context.js";
import type { Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { createLanguageKeyboard, createSavingsModeKeyboard, createSettingsKeyboard } from "../../keyboards.js";
import { dialogueManager } from "../../../llm/session.js";
import {
  SupportedLanguage,
  TranslationDictionary,
  escapeMarkdown,
  languageFromTelegram,
  t,
} from "@bublik/core/i18n/translations.js";
import { replyNotConfigured } from "./common.js";

export async function showSettings(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const digestStatus = profile.digestEnabled ? t(lang, "settings_digests_on") : t(lang, "settings_digests_off");

  let schedKey: keyof TranslationDictionary = "sched_monthly";
  if (profile.paydayScheduleType === "biweekly") schedKey = "sched_biweekly";
  else if (profile.paydayScheduleType === "twice_monthly") schedKey = "sched_twice_monthly";
  else if (profile.paydayScheduleType === "last_day") schedKey = "sched_last_day";
  const scheduleName = t(lang, schedKey);

  const message =
    t(lang, "settings_title") +
    "\n\n" +
    t(lang, "settings_summary", {
      language: t(lang, "language_name"),
      timezone: escapeMarkdown(profile.timezone),
      currency: profile.currency,
      digests: digestStatus,
      schedule: scheduleName,
    });

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(message, {
        parse_mode: "Markdown",
        reply_markup: createSettingsKeyboard(profile),
      });
      return;
    } catch {}
  }

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createSettingsKeyboard(profile),
  });
}

export async function showLanguageMenu(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

  const text = t(lang, "lang_menu_title");
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, {
        parse_mode: "Markdown",
        reply_markup: createLanguageKeyboard(lang),
      });
      return;
    } catch {}
  }

  await ctx.reply(text, {
    parse_mode: "Markdown",
    reply_markup: createLanguageKeyboard(lang),
  });
}

export async function showSavingsModeMenu(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const cur = profile.currency;
  const telemetry = await financeService.getFinancialTelemetry(userId);
  const currentDsts = telemetry ? FinanceEngine.formatCents(telemetry.dailySafeToSpend, cur) : "—";

  let modeDesc = t(lang, "savings_menu_desc_normal");
  if (profile.savingsMode === "moderate") {
    modeDesc = t(lang, "savings_menu_desc_moderate");
  } else if (profile.savingsMode === "hardcore") {
    modeDesc = t(lang, "savings_menu_desc_hardcore");
  } else if (profile.savingsMode === "custom") {
    const customStr = profile.customDailyLimit ? FinanceEngine.formatCents(profile.customDailyLimit, cur) : "—";
    modeDesc = t(lang, "savings_menu_desc_custom", { limit: customStr });
  }

  const text =
    t(lang, "savings_menu_title") +
    "\n\n" +
    `${t(lang, "savings_active_header")}\n${modeDesc}\n\n` +
    t(lang, "savings_current_limit", { amount: currentDsts }) +
    "\n\n" +
    t(lang, "savings_pick_prompt");

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, {
        parse_mode: "Markdown",
        reply_markup: createSavingsModeKeyboard(profile.savingsMode || "normal", lang),
      });
      return;
    } catch {}
  }

  await ctx.reply(text, {
    parse_mode: "Markdown",
    reply_markup: createSavingsModeKeyboard(profile.savingsMode || "normal", lang),
  });
}
