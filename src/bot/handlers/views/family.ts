// Family access: invite link, members, partner notifications.
import { InlineKeyboard, type Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { householdIdOf, memberIdOf, setHouseholdContext } from "../../household-context.js";
import { createMainMenuKeyboard } from "../../keyboards.js";
import { setMiniAppMenuButton } from "../../webapp-link.js";
import { SupportedLanguage, escapeMarkdown, languageFromTelegram, t } from "@bublik/core/i18n/translations.js";
import { replyNotConfigured } from "./common.js";

const INVITE_RE = /^\/start(?:@\w+)?\s+join_([A-Za-z0-9_-]{6,32})$/;

/** The invite code of a "/start join_XXXX" message, if it is one. */
export function parseInviteCode(text: string | undefined): string | null {
  const match = text?.trim().match(INVITE_RE);
  return match ? match[1] : null;
}

function displayNameOf(ctx: Context): string | null {
  const name = [ctx.from?.first_name, ctx.from?.last_name].filter(Boolean).join(" ").trim();
  return name || ctx.from?.username || null;
}

async function reply(ctx: Context, text: string, keyboard?: InlineKeyboard) {
  if (ctx.callbackQuery) {
    try {
      await ctx.editMessageText(text, { parse_mode: "Markdown", reply_markup: keyboard });
      return;
    } catch {}
  }
  await ctx.reply(text, { parse_mode: "Markdown", reply_markup: keyboard });
}

export async function showFamily(ctx: Context, financeService: FinanceService) {
  const householdId = householdIdOf(ctx);
  const memberId = memberIdOf(ctx);
  const profile = await financeService.getProfile(householdId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }
  const lang = (profile.language as SupportedLanguage) || "en";
  const members = await financeService.household.getMembers(householdId);
  const me = members.find((m) => m.userId === memberId);

  let body = `${t(lang, "family_title")}\n\n`;
  if (members.length <= 1) {
    body += t(lang, "family_solo_desc");
  } else {
    body += `${t(lang, "family_members_header")}\n`;
    for (const m of members) {
      const name = escapeMarkdown(m.displayName || t(lang, "family_unnamed"));
      const you = m.userId === memberId ? t(lang, "family_you_suffix") : "";
      const role = m.role === "owner" ? t(lang, "family_role_owner") : t(lang, "family_role_member");
      body += `• *${name}*${you} — ${role}\n`;
    }
    const alertsKey =
      me?.partnerAlerts === "all"
        ? "family_alerts_all"
        : me?.partnerAlerts === "off"
          ? "family_alerts_off"
          : "family_alerts_large";
    body += `\n${t(lang, "family_alerts_current", { mode: t(lang, alertsKey) })}`;
  }

  const kb = new InlineKeyboard();
  if (memberId === householdId) {
    kb.text(t(lang, "family_btn_invite"), "fam:invite").row();
  }
  if (members.length > 1) {
    kb.text(t(lang, "family_btn_alerts_all"), "fam:alerts:all")
      .text(t(lang, "family_btn_alerts_large"), "fam:alerts:large")
      .text(t(lang, "family_btn_alerts_off"), "fam:alerts:off")
      .row();
    if (memberId === householdId) {
      for (const m of members.filter((x) => x.userId !== householdId)) {
        kb.text(t(lang, "family_btn_remove", { name: m.displayName || "—" }), `fam:remove:${m.userId}`).row();
      }
    } else {
      kb.text(t(lang, "family_btn_leave"), "fam:leave").row();
    }
  }
  kb.text(t(lang, "settings_back_settings"), "menu:settings");
  await reply(ctx, body, kb);
}

export async function createFamilyInvite(ctx: Context, financeService: FinanceService) {
  const householdId = householdIdOf(ctx);
  const profile = await financeService.getProfile(householdId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }
  const lang = (profile.language as SupportedLanguage) || "en";
  if (memberIdOf(ctx) !== householdId) {
    await ctx.reply(t(lang, "family_only_owner_invites"));
    return;
  }
  const code = await financeService.household.createInvite(householdId, memberIdOf(ctx), displayNameOf(ctx));
  const link = `https://t.me/${ctx.me.username}?start=join_${code}`;
  await ctx.reply(t(lang, "family_invite_created", { link }), {
    parse_mode: "Markdown",
    link_preview_options: { is_disabled: true },
  });
}

/** "/start join_XXXX": the partner opens the invite link. */
export async function handleJoin(ctx: Context, financeService: FinanceService, code: string) {
  const memberId = memberIdOf(ctx);
  const lang = languageFromTelegram(ctx.from?.language_code);
  const result = await financeService.household.acceptInvite(code, memberId, displayNameOf(ctx));
  if (!result.ok) {
    const key =
      result.reason === "expired"
        ? "family_join_expired"
        : result.reason === "used"
          ? "family_join_used"
          : result.reason === "own"
            ? "family_join_own"
            : result.reason === "owner_with_members"
              ? "family_join_has_members"
              : "family_join_invalid";
    await ctx.reply(t(lang, key), { parse_mode: "Markdown" });
    return;
  }

  setHouseholdContext(ctx, { householdId: result.householdId, memberId });
  const profile = await financeService.getProfile(result.householdId);
  const householdLang = (profile?.language as SupportedLanguage) || lang;
  const members = await financeService.household.getMembers(result.householdId);
  const owner = members.find((m) => m.userId === result.householdId);

  await ctx.reply(t(householdLang, "family_join_success", { name: escapeMarkdown(owner?.displayName || "—") }), {
    parse_mode: "Markdown",
    reply_markup: createMainMenuKeyboard(householdLang),
  });
  if (ctx.chat) await setMiniAppMenuButton(ctx.api, householdLang, ctx.chat.id).catch(() => {});
  await ctx.reply(t(householdLang, "family_join_link_card"), {
    parse_mode: "Markdown",
    reply_markup: new InlineKeyboard().text(t(householdLang, "mono_btn_add_mine"), "mono:add"),
  });

  try {
    await ctx.api.sendMessage(
      result.householdId,
      t(householdLang, "family_partner_joined", { name: escapeMarkdown(displayNameOf(ctx) || "—") }),
      { parse_mode: "Markdown" }
    );
  } catch (err) {
    console.error("Could not tell the owner about the new member:", err);
  }
}

export async function setPartnerAlerts(ctx: Context, financeService: FinanceService, mode: "all" | "large" | "off") {
  await financeService.household.setPartnerAlerts(memberIdOf(ctx), mode);
  return showFamily(ctx, financeService);
}

export async function removeFamilyMember(ctx: Context, financeService: FinanceService, targetId: string) {
  const householdId = householdIdOf(ctx);
  const memberId = memberIdOf(ctx);
  const profile = await financeService.getProfile(householdId);
  const lang = (profile?.language as SupportedLanguage) || "en";
  // The owner removes anyone; a member can only leave
  if (memberId !== householdId && targetId !== memberId) return;
  const removed = await financeService.household.removeMember(householdId, targetId);
  if (removed) {
    setHouseholdContext(ctx, {
      householdId: memberId === targetId ? memberId : householdId,
      memberId,
    });
    await ctx.reply(t(lang, targetId === memberId ? "family_left" : "family_removed"), { parse_mode: "Markdown" });
    try {
      if (targetId !== memberId) await ctx.api.sendMessage(targetId, t(lang, "family_you_were_removed"));
    } catch {}
  }
  if (memberId !== targetId) return showFamily(ctx, financeService);
}
