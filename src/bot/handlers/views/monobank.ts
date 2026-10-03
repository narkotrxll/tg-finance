// Linked Monobank cards: list, add, remove.
import { InlineKeyboard, type Context } from "grammy";
import type { FinanceService } from "../../../engine/service.js";
import { createMonobankDeleteKeyboard, createMonobankKeyboard } from "../../keyboards.js";
import { wizardStore } from "../../wizard.js";
import { dialogueManager } from "../../../llm/session.js";
import { SupportedLanguage, languageFromTelegram, t } from "../../../i18n/translations.js";

function formatSyncAgo(lastSyncSec: number | null | undefined, lang: SupportedLanguage): string {
  const diffSec = lastSyncSec ? Math.floor(Date.now() / 1000) - lastSyncSec : 0;
  if (diffSec < 60) return t(lang, "sync_just_now");
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t(lang, "sync_minutes_ago", { n: mins });
  return t(lang, "sync_hours_ago", { n: Math.floor(mins / 60) });
}

export async function showMonobankMenu(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  if (userId) dialogueManager.clearSession(userId);

  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
  const accounts = await financeService.getMonobankAccounts(userId);

  let body = `${t(lang, "mono_title")}\n\n${t(lang, "mono_desc")}\n\n`;

  if (accounts.length === 0) {
    body += t(lang, "mono_no_cards");
  } else {
    body += `${t(lang, "mono_cards_list", { count: accounts.length })}\n`;
    for (const acc of accounts) {
      const syncAgo = formatSyncAgo(acc.lastSyncTime, lang);
      const cleanLabel = acc.accountName.replace(/([*_`\[])/g, "\\$1");
      const maskedPan = acc.maskedPan ? `••${acc.maskedPan.slice(-4)}` : "UAH";
      body += `${t(lang, "mono_card_item", {
        label: cleanLabel,
        maskedPan,
        syncAgo,
      })}\n`;
    }
  }

  const keyboard = createMonobankKeyboard(accounts, lang);

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(body, {
        parse_mode: "Markdown",
        reply_markup: keyboard,
      });
      return;
    } catch (e) {}
  }

  await ctx.reply(body, {
    parse_mode: "Markdown",
    reply_markup: keyboard,
  });
}

export async function startAddMonobankWizard(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  dialogueManager.clearSession(userId);
  wizardStore.setState(userId, { step: "awaiting_mono_token" });

  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

  const cancelKb = new InlineKeyboard().text(t(lang, "btn_cancel"), "wiz:cancel");

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(t(lang, "mono_prompt_token"), {
        parse_mode: "Markdown",
        reply_markup: cancelKb,
      });
      return;
    } catch (e) {}
  }

  await ctx.reply(t(lang, "mono_prompt_token"), {
    parse_mode: "Markdown",
    reply_markup: cancelKb,
  });
}

export async function showMonobankDeleteMenu(ctx: Context, financeService: FinanceService) {
  const userId = String(ctx.from?.id);
  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
  const accounts = await financeService.getMonobankAccounts(userId);

  if (accounts.length === 0) {
    return showMonobankMenu(ctx, financeService);
  }

  const keyboard = createMonobankDeleteKeyboard(accounts, lang);

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(t(lang, "mono_select_card_delete"), {
        parse_mode: "Markdown",
        reply_markup: keyboard,
      });
      return;
    } catch (e) {}
  }

  await ctx.reply(t(lang, "mono_select_card_delete"), {
    parse_mode: "Markdown",
    reply_markup: keyboard,
  });
}
