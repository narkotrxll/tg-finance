// Linked Monobank accounts: list with balances, which ones the budget counts, add, remove.
import { householdIdOf, memberIdOf } from "../../household-context.js";
import { InlineKeyboard, type Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { MonobankAccount } from "@bublik/core/db/schema.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { createMonobankDeleteKeyboard, createMonobankKeyboard } from "../../keyboards.js";
import { wizardStore } from "../../wizard.js";
import { dialogueManager } from "../../../llm/session.js";
import { currencyRates } from "@bublik/core/services/currency.js";
import { SupportedLanguage, escapeMarkdown, languageFromTelegram, t } from "@bublik/core/i18n/translations.js";

export function formatSyncAgo(lastSyncSec: number | null | undefined, lang: SupportedLanguage): string {
  if (!lastSyncSec) return t(lang, "sync_pending");
  const diffSec = Math.floor(Date.now() / 1000) - lastSyncSec;
  if (diffSec < 60) return t(lang, "sync_just_now");
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t(lang, "sync_minutes_ago", { n: mins });
  return t(lang, "sync_hours_ago", { n: Math.floor(mins / 60) });
}

const CURRENCY_SIGNS: Record<number, string> = { 980: "UAH", 840: "USD", 978: "EUR", 985: "PLN", 826: "GBP" };

function formatAccountBalance(acc: MonobankAccount, lang: SupportedLanguage): string {
  if (acc.balance === null || acc.balance === undefined) return "";
  const own = acc.balance - (acc.creditLimit || 0);
  const currency = CURRENCY_SIGNS[acc.currencyCode] || "UAH";
  let text = FinanceEngine.formatCents(own, currency);
  if (acc.creditLimit > 0 && own < 0) {
    text = t(lang, "mono_credit_used", { amount: FinanceEngine.formatCents(-own, currency) });
  }
  return ` — ${text}`;
}

async function reply(ctx: Context, body: string, keyboard: InlineKeyboard) {
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(body, { parse_mode: "Markdown", reply_markup: keyboard });
      return;
    } catch {}
  }
  await ctx.reply(body, { parse_mode: "Markdown", reply_markup: keyboard });
}

export async function showMonobankMenu(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));

  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
  const accounts = await financeService.getMonobankAccounts(userId);
  const names = await financeService.household.getMemberNames(userId);
  const multipleMembers = new Set(accounts.map((a) => a.memberId)).size > 1 || names.size > 1;

  let body = `${t(lang, "mono_title")}\n\n${t(lang, "mono_desc")}\n\n`;

  if (accounts.length === 0) {
    body += t(lang, "mono_no_cards");
  } else {
    const byMember = new Map<string, MonobankAccount[]>();
    for (const acc of accounts) {
      const key = acc.memberId || userId;
      byMember.set(key, [...(byMember.get(key) || []), acc]);
    }
    for (const [member, list] of byMember) {
      if (multipleMembers) body += `👤 *${escapeMarkdown(names.get(member) || t(lang, "family_unnamed"))}*\n`;
      for (const acc of list.filter((a) => !a.isJar)) {
        const mark = acc.isTracked ? "✅" : "⬜";
        const label = escapeMarkdown(acc.accountName);
        const note = acc.isTracked
          ? ` · ${formatSyncAgo(acc.lastSyncTime, lang)}`
          : ` · ${t(lang, "mono_not_tracked")}`;
        body += `${mark} ${label}${formatAccountBalance(acc, lang)}${note}\n`;
      }
      for (const jar of list.filter((a) => a.isJar)) {
        body += `🫙 ${escapeMarkdown(jar.accountName)}${formatAccountBalance(jar, lang)}\n`;
      }
      body += "\n";
    }
    body += t(lang, "mono_tracked_hint");
  }

  await reply(ctx, body, createMonobankKeyboard(accounts, lang));
}

/** Which accounts the budget counts: tap to switch. */
export async function showMonobankTrackingMenu(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
  const accounts = (await financeService.getMonobankAccounts(userId)).filter((a) => !a.isJar);
  const names = await financeService.household.getMemberNames(userId);

  const kb = new InlineKeyboard();
  for (const acc of accounts) {
    const owner = names.size > 1 && acc.memberId ? ` (${names.get(acc.memberId) || "—"})` : "";
    kb.text(`${acc.isTracked ? "✅" : "⬜"} ${acc.accountName}${owner}`, `mono:toggle:${acc.id}`).row();
  }
  kb.text(t(lang, "btn_back"), "menu:monobank");
  await reply(ctx, t(lang, "mono_tracking_title"), kb);
}

export async function startAddMonobankWizard(ctx: Context, financeService: FinanceService) {
  const memberId = memberIdOf(ctx);
  dialogueManager.clearSession(memberId);
  wizardStore.setState(memberId, { step: "awaiting_mono_token" });

  const lang =
    ((await financeService.getProfile(householdIdOf(ctx)))?.language as SupportedLanguage) ||
    languageFromTelegram(ctx.from?.language_code);
  const cancelKb = new InlineKeyboard().text(t(lang, "btn_cancel"), "wiz:cancel");

  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(t(lang, "mono_prompt_token"), {
        parse_mode: "Markdown",
        reply_markup: cancelKb,
        link_preview_options: { is_disabled: true },
      });
      return;
    } catch {}
  }

  await ctx.reply(t(lang, "mono_prompt_token"), {
    parse_mode: "Markdown",
    reply_markup: cancelKb,
    link_preview_options: { is_disabled: true },
  });
}

export async function showMonobankDeleteMenu(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  const profile = await financeService.getProfile(userId);
  const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
  const accounts = (await financeService.getMonobankAccounts(userId)).filter((a) => !a.isJar);

  if (accounts.length === 0) {
    return showMonobankMenu(ctx, financeService);
  }
  await reply(ctx, t(lang, "mono_select_card_delete"), createMonobankDeleteKeyboard(accounts, lang));
}

/** Short summary after linking: what was found and what the budget will count. */
export function describeLinkedAccounts(accounts: MonobankAccount[], lang: SupportedLanguage): string {
  const cards = accounts.filter((a) => !a.isJar);
  const jars = accounts.filter((a) => a.isJar);
  const lines = cards.map(
    (a) => `${a.isTracked ? "✅" : "⬜"} ${escapeMarkdown(a.accountName)}${formatAccountBalance(a, lang)}`
  );
  if (jars.length > 0) {
    lines.push(t(lang, "mono_jars_found", { count: jars.length }));
  }
  // Keep conversions of USD/EUR balances ready for the first status screen
  if (cards.some((a) => a.currencyCode !== 980)) currencyRates.refresh().catch(() => {});
  return lines.join("\n");
}
