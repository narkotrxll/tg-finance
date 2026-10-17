// First steps of the text-input wizards (the following steps live in ../wizard-steps.ts).
import { memberIdOf } from "../../household-context.js";
import type { Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { wizardStore } from "../../wizard.js";
import { dialogueManager } from "../../../llm/session.js";
import { TranslationDictionary, t } from "@bublik/core/i18n/translations.js";
import { userLanguage } from "./common.js";

type WizardStep = Parameters<typeof wizardStore.setState>[1]["step"];

/** Starts a wizard: ends any AI dialogue, remembers the step and sends its first prompt. */
async function startWizard(
  ctx: Context,
  financeService: FinanceService | undefined,
  step: WizardStep,
  promptKey: keyof TranslationDictionary
) {
  const memberId = memberIdOf(ctx);
  dialogueManager.clearSession(memberId);
  wizardStore.setState(memberId, { step });
  const lang = await userLanguage(ctx, financeService);
  return ctx.reply(t(lang, promptKey), { parse_mode: "Markdown" });
}

export function startSetupIncomeWizard(ctx: Context, financeService?: FinanceService) {
  return startWizard(ctx, financeService, "awaiting_income_amount", "wizard_income_prompt");
}

export function startAddFixedWizard(ctx: Context, financeService?: FinanceService) {
  return startWizard(ctx, financeService, "awaiting_fixed_name", "wizard_fixed_name_prompt");
}

export function startAddGoalWizard(ctx: Context, financeService?: FinanceService) {
  return startWizard(ctx, financeService, "awaiting_goal_name", "wizard_goal_name_prompt");
}

export function startAddExtraIncomeWizard(ctx: Context, financeService?: FinanceService) {
  return startWizard(ctx, financeService, "awaiting_extra_income_amount", "wizard_extra_income_prompt");
}

export function startCustomLimitWizard(ctx: Context, financeService?: FinanceService) {
  return startWizard(ctx, financeService, "awaiting_custom_daily_limit", "wizard_custom_limit_prompt");
}
