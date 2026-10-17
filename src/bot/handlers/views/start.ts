// /start — welcome screen and first-run onboarding.
import { householdIdOf, memberIdOf } from "../../household-context.js";
import { InlineKeyboard, type Context } from "grammy";
import { miniAppUrl, setMiniAppMenuButton } from "../../webapp-link.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { createMainMenuKeyboard, createOnboardingKeyboard } from "../../keyboards.js";
import { dialogueManager } from "../../../llm/session.js";
import { SupportedLanguage, languageFromTelegram, t } from "@bublik/core/i18n/translations.js";

export async function showStart(ctx: Context, financeService?: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));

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

  // The "💰 Budget" button next to the message field opens the Mini App
  if (hasProfile && ctx.chat) {
    await setMiniAppMenuButton(ctx.api, lang, ctx.chat.id).catch(() => {});
    const appUrl = miniAppUrl();
    if (appUrl) {
      await ctx.reply(t(lang, "webapp_intro"), {
        parse_mode: "Markdown",
        reply_markup: new InlineKeyboard().webApp(t(lang, "btn_open_app"), appUrl),
      });
    }
  }

  // First run: offer income setup right away
  if (financeService && !hasProfile) {
    await ctx.reply(t(lang, "status_not_setup"), {
      parse_mode: "Markdown",
      reply_markup: createOnboardingKeyboard(lang),
    });
  }
}
