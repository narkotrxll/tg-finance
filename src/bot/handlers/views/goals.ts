// Savings goals (piggy banks).
import { householdIdOf, memberIdOf } from "../../household-context.js";
import type { Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { createGoalsKeyboard } from "../../keyboards.js";
import { dialogueManager } from "../../../llm/session.js";
import { SupportedLanguage, escapeMarkdown, t } from "@bublik/core/i18n/translations.js";
import { replyNotConfigured } from "./common.js";

export async function showGoals(ctx: Context, financeService: FinanceService) {
  const userId = householdIdOf(ctx);
  dialogueManager.clearSession(memberIdOf(ctx));
  const profile = await financeService.getProfile(userId);
  if (!profile) {
    await replyNotConfigured(ctx);
    return;
  }

  const lang = (profile.language as SupportedLanguage) || "en";
  const goals = await financeService.getGoals(userId);

  if (goals.length === 0) {
    await ctx.reply(t(lang, "goals_empty"), {
      parse_mode: "Markdown",
      reply_markup: createGoalsKeyboard([], profile.currency, lang),
    });
    return;
  }

  let message = t(lang, "goals_title") + "\n\n";

  for (const g of goals) {
    const targetStr = FinanceEngine.formatCents(g.targetAmount, profile.currency);
    const curStr = FinanceEngine.formatCents(g.currentAmount, profile.currency);
    const percent = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0;
    const bar = FinanceEngine.renderProgressBar(percent, 10);
    const remaining = Math.max(0, g.targetAmount - g.currentAmount);
    const remStr = FinanceEngine.formatCents(remaining, profile.currency);

    message +=
      t(lang, "goals_item", {
        name: escapeMarkdown(g.name),
        current: curStr,
        target: targetStr,
        bar,
        remaining: remStr,
      }) + "\n\n";
  }

  message += t(lang, "goals_footer");

  await ctx.reply(message, {
    parse_mode: "Markdown",
    reply_markup: createGoalsKeyboard(goals, profile.currency, lang),
  });
}
