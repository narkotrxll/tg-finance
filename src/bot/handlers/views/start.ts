// /start — welcome screen and first-run onboarding.
import type { Context } from "grammy";
import type { FinanceService } from "../../../engine/service.js";
import { createMainMenuKeyboard, createStatusInlineKeyboard } from "../../keyboards.js";
import { dialogueManager } from "../../../llm/session.js";
import { SupportedLanguage, languageFromTelegram, t } from "../../../i18n/translations.js";

export async function showStart(ctx: Context, financeService?: FinanceService) {
  const userId = String(ctx.from?.id);
  if (userId) dialogueManager.clearSession(userId);

  let lang: SupportedLanguage = languageFromTelegram(ctx.from?.language_code);
  let hasProfile = false;
  if (financeService && userId) {
    const profile = await financeService.getProfile(userId);
    if (profile?.language) lang = profile.language as SupportedLanguage;
    hasProfile = profile !== null;
  }

  await ctx.reply(t(lang, "start_welcome"), {
    parse_mode: "Markdown",
    reply_markup: createMainMenuKeyboard(lang),
  });

  // First run: offer income setup right away
  if (financeService && !hasProfile) {
    await ctx.reply(t(lang, "status_not_setup"), {
      parse_mode: "Markdown",
      reply_markup: createStatusInlineKeyboard(lang),
    });
  }
}
