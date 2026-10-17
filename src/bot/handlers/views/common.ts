import type { Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { householdIdOf } from "../../household-context.js";
import { createOnboardingKeyboard } from "../../keyboards.js";
import { SupportedLanguage, languageFromTelegram, t } from "@bublik/core/i18n/translations.js";

/** The user's saved language, or their Telegram app language when there is no profile yet. */
export async function userLanguage(ctx: Context, financeService?: FinanceService): Promise<SupportedLanguage> {
  const profile = financeService && ctx.from ? await financeService.getProfile(householdIdOf(ctx)) : null;
  return (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
}

/** Users without a profile get the onboarding prompt instead of a dead end. */
export async function replyNotConfigured(ctx: Context) {
  const lang = languageFromTelegram(ctx.from?.language_code);
  await ctx.reply(t(lang, "status_not_setup"), {
    parse_mode: "Markdown",
    reply_markup: createOnboardingKeyboard(lang),
  });
}
