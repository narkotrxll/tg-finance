import { householdIdOf, memberIdOf } from "../household-context.js";
import { CommandContext, Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { createMainMenuKeyboard } from "../keyboards.js";
import { wizardStore } from "../wizard.js";
import { dialogueManager } from "../../llm/session.js";
import { SupportedLanguage, languageFromTelegram, t } from "@bublik/core/i18n/translations.js";
import { showStart } from "./views/start.js";
import { showHistory, showIncomeOverview, showStats, showStatus, undoLastTransaction } from "./views/status.js";
import { showGoals } from "./views/goals.js";
import { showDebtSnowball, showDebts, showObligations } from "./views/debts.js";
import { showLanguageMenu, showSettings } from "./views/settings.js";
import { startAddExtraIncomeWizard, startAddGoalWizard } from "./views/wizards.js";
import { showMonobankMenu } from "./views/monobank.js";
import { createFamilyInvite, handleJoin, parseInviteCode, showFamily } from "./views/family.js";

// Screens live in ./views; they are re-exported so other handlers can import them from here.
export * from "./views/start.js";
export * from "./views/status.js";
export * from "./views/goals.js";
export * from "./views/debts.js";
export * from "./views/settings.js";
export * from "./views/wizards.js";
export * from "./views/monobank.js";
export * from "./views/family.js";

export function registerCommandHandlers(bot: any, financeService: FinanceService) {
  bot.command("start", (ctx: CommandContext<Context>) => {
    // Invite link from a partner: t.me/<bot>?start=join_XXXX
    const inviteCode = parseInviteCode(ctx.message?.text);
    if (inviteCode) return handleJoin(ctx, financeService, inviteCode);
    return showStart(ctx, financeService);
  });
  bot.command("family", (ctx: CommandContext<Context>) => showFamily(ctx, financeService));
  bot.command("invite", (ctx: CommandContext<Context>) => createFamilyInvite(ctx, financeService));
  bot.command("status", (ctx: CommandContext<Context>) => showStatus(ctx, financeService));
  bot.command("stats", (ctx: CommandContext<Context>) => showStats(ctx, financeService));
  bot.command("goals", (ctx: CommandContext<Context>) => showGoals(ctx, financeService));
  bot.command("debts", (ctx: CommandContext<Context>) => showDebts(ctx, financeService));
  bot.command("snowball", (ctx: CommandContext<Context>) => showDebtSnowball(ctx, financeService));
  bot.command("list_fixed", (ctx: CommandContext<Context>) => showObligations(ctx, financeService));
  bot.command("history", (ctx: CommandContext<Context>) => showHistory(ctx, financeService));
  bot.command("settings", (ctx: CommandContext<Context>) => showSettings(ctx, financeService));
  bot.command("language", (ctx: CommandContext<Context>) => showLanguageMenu(ctx, financeService));
  bot.command("monobank", (ctx: CommandContext<Context>) => showMonobankMenu(ctx, financeService));
  bot.command("undo", (ctx: CommandContext<Context>) => undoLastTransaction(ctx, financeService));

  bot.command("cancel", async (ctx: CommandContext<Context>) => {
    const userId = householdIdOf(ctx);
    const memberId = memberIdOf(ctx);
    wizardStore.clearState(memberId);
    dialogueManager.clearSession(memberId);
    const profile = await financeService.getProfile(userId);
    const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);
    await ctx.reply(t(lang, "wizard_cancelled"), { reply_markup: createMainMenuKeyboard(lang) });
  });

  bot.command("income", async (ctx: CommandContext<Context>) => {
    const cards = await financeService.getMonobankAccounts(householdIdOf(ctx));
    if (cards.some((a) => !a.isJar && a.isTracked)) return showIncomeOverview(ctx, financeService);
    return startAddExtraIncomeWizard(ctx, financeService);
  });
  bot.command("goal", (ctx: CommandContext<Context>) => startAddGoalWizard(ctx, financeService));

  bot.command("help", async (ctx: CommandContext<Context>) => {
    const userId = householdIdOf(ctx);
    const profile = await financeService.getProfile(userId);
    const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

    await ctx.reply(t(lang, "help_text"), { parse_mode: "Markdown", reply_markup: createMainMenuKeyboard(lang) });
  });
}
