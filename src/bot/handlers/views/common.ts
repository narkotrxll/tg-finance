import type { Context } from "grammy";
import type { FinanceService } from "../../../engine/service.js";
import { createStatusInlineKeyboard } from "../../keyboards.js";
import { SupportedLanguage, languageFromTelegram, t } from "../../../i18n/translations.js";

/** The user's saved language, or their Telegram app language when there is no profile yet. */
export async function userLanguage(ctx: Context, financeService?: FinanceService): Promise<SupportedLanguage> {
  const profile = financeService && ctx.from ? await financeService.getProfile(String(ctx.from.id)) : null;
  return (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
}

/** Users without a profile get the onboarding prompt instead of a dead end. */
export async function replyNotConfigured(ctx: Context) {
  const lang = languageFromTelegram(ctx.from?.language_code);
  await ctx.reply(t(lang, "status_not_setup"), {
    parse_mode: "Markdown",
    reply_markup: createStatusInlineKeyboard(lang),
  });
}
