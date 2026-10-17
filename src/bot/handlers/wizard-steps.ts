import { memberIdOf } from "../household-context.js";
import type { Context } from "grammy";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { FinancialProfile } from "@bublik/core/db/schema.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { createCategoryPickerKeyboard, createPaydayScheduleKeyboard } from "../keyboards.js";
import { wizardStore } from "../wizard.js";
import { SupportedLanguage, escapeMarkdown, t } from "@bublik/core/i18n/translations.js";
import { MonobankService } from "@bublik/core/services/monobank.js";
import type { MonobankSyncScheduler } from "../../scheduler/monobank_sync.js";
import { showStatus } from "./views/status.js";
import { showGoals } from "./views/goals.js";
import { showDebts } from "./views/debts.js";
import { describeLinkedAccounts, showMonobankMenu } from "./views/monobank.js";
import { accountTypeName } from "../../scheduler/monobank_sync.js";
import { isCancelText } from "./menu-buttons.js";

type ActiveWizard = NonNullable<ReturnType<typeof wizardStore.getState>>;

const NOT_A_WIZARD_STEP = Symbol("not-a-wizard-step");

export interface WizardStepInput {
  ctx: Context;
  text: string;
  userId: string;
  lang: SupportedLanguage;
  profile: FinancialProfile | null;
  wizard: ActiveWizard;
  financeService: FinanceService;
  monobankScheduler?: MonobankSyncScheduler;
}

/**
 * Handles a text message while a multi-step wizard is active
 * (income setup, goals, bills, Monobank token...).
 * Returns false for an unknown step, so the message is processed as a normal expense.
 */
export async function handleWizardStep(input: WizardStepInput): Promise<boolean> {
  return (await runWizardStep(input)) !== NOT_A_WIZARD_STEP;
}

async function runWizardStep(input: WizardStepInput): Promise<unknown> {
  const { ctx, text, userId, lang, profile, wizard, financeService, monobankScheduler } = input;
  const memberId = memberIdOf(ctx);

  if (isCancelText(text)) {
    wizardStore.clearState(memberId);
    await ctx.reply(t(lang, "wizard_cancelled"));
    return;
  }

  // Step: awaiting custom daily limit
  if (wizard.step === "awaiting_custom_daily_limit") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_limit"), { parse_mode: "Markdown" });
      return;
    }

    const customLimitCents = Math.round(num * 100);
    wizardStore.clearState(memberId);

    const telemetry = await financeService.getFinancialTelemetry(userId);
    const cur = telemetry?.currency || "UAH";
    const maxDaily =
      telemetry && telemetry.daysUntilPayday > 0
        ? Math.floor(telemetry.remainingFreeDisposable / telemetry.daysUntilPayday)
        : customLimitCents;

    await financeService.setSavingsMode(userId, "custom", customLimitCents);

    const formattedCustom = FinanceEngine.formatCents(customLimitCents, cur);
    let warningText = "";
    if (customLimitCents > maxDaily) {
      const maxFormatted = FinanceEngine.formatCents(maxDaily, cur);
      warningText = t(lang, "wizard_custom_limit_warning", {
        max: maxFormatted,
        amount: formattedCustom,
      });
    } else {
      const monthlySaved = Math.max(0, (maxDaily - customLimitCents) * (telemetry?.daysUntilPayday || 30));
      if (monthlySaved > 0) {
        const savedStr = FinanceEngine.formatCents(monthlySaved, cur);
        warningText = t(lang, "wizard_custom_limit_savings", { amount: savedStr });
      }
    }

    await ctx.reply(t(lang, "wizard_custom_limit_success", { amount: formattedCustom }) + warningText, {
      parse_mode: "Markdown",
    });
    return showStatus(ctx, financeService);
  }

  // Step: awaiting Monobank Personal Token — links every card and jar of this person at once
  if (wizard.step === "awaiting_mono_token") {
    const token = text.trim();
    // The token is a secret: remove it from the chat history right away.
    const tokenMessageDeleted = await ctx
      .deleteMessage()
      .then(() => true)
      .catch(() => false);
    try {
      const clientInfo = await MonobankService.getClientInfo(token);
      monobankScheduler?.noteTokenCall(token);
      if (!clientInfo.accounts || clientInfo.accounts.length === 0) {
        await ctx.reply(t(lang, "mono_invalid_token"), { parse_mode: "Markdown" });
        return;
      }

      // Linking cards is enough to start: the budget then follows the real balance
      await financeService.ensureProfile(userId, lang);
      await financeService.bank.upsertClientAccounts({
        householdId: userId,
        memberId,
        token,
        clientInfo,
        nameForType: (type) => accountTypeName(type, lang),
      });
      wizardStore.clearState(memberId);

      const accounts = (await financeService.getMonobankAccounts(userId)).filter((a) => a.memberId === memberId);
      const deletedNotice = tokenMessageDeleted ? t(lang, "mono_token_message_deleted") + "\n\n" : "";
      await ctx.reply(
        deletedNotice + t(lang, "mono_linked_success", { list: describeLinkedAccounts(accounts, lang) }),
        { parse_mode: "Markdown" }
      );
      return showMonobankMenu(ctx, financeService);
    } catch (err: any) {
      if (err.message === "RATE_LIMIT") {
        await ctx.reply(t(lang, "mono_rate_limit"), { parse_mode: "Markdown" });
      } else {
        await ctx.reply(t(lang, "mono_invalid_token"), { parse_mode: "Markdown" });
      }
      return;
    }
  }

  // Older chats may still be in the "name this card" step: names are automatic now
  if (wizard.step === "awaiting_mono_label") {
    wizardStore.clearState(memberId);
    return showMonobankMenu(ctx, financeService);
  }

  // Step: awaiting remaining debt balance
  if (wizard.step === "awaiting_debt_balance") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_debt_balance"));
      return;
    }

    const obligationId = wizard.data?.obligationId;
    const name = wizard.data?.name || t(lang, "debt_default_name");
    const balanceCents = Math.round(num * 100);

    if (obligationId) {
      await financeService.updateFixedObligationBalance(obligationId, userId, balanceCents);
    }

    wizardStore.clearState(memberId);

    const cleanName = name.replace(/([*_`[])/g, "\\$1");
    await ctx.reply(
      t(lang, "debts_balance_updated", {
        name: cleanName,
        amount: Math.round(num),
      }),
      { parse_mode: "Markdown" }
    );

    return showDebts(ctx, financeService);
  }

  // Step: awaiting income amount
  if (wizard.step === "awaiting_income_amount") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_income"), { parse_mode: "Markdown" });
      return;
    }

    const amountCents = Math.round(num * 100);
    wizardStore.clearState(memberId);

    await ctx.reply(t(lang, "wizard_income_step2"), {
      parse_mode: "Markdown",
      reply_markup: createPaydayScheduleKeyboard(amountCents, lang),
    });
    return;
  }

  // Step: awaiting biweekly anchor date
  if (wizard.step === "awaiting_biweekly_anchor") {
    const match = text.match(/(\d{4})[-.](\d{1,2})[-.](\d{1,2})/);
    if (!match) {
      await ctx.reply(t(lang, "wizard_invalid_date"), { parse_mode: "Markdown" });
      return;
    }

    const incomeCents = wizard.data?.incomeCents || 5000000;
    const anchorDate = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;

    await financeService.setIncome({
      userId,
      monthlyIncomeCents: incomeCents,
      language: lang,
      paydayScheduleType: "biweekly",
      paydayAnchorDate: anchorDate,
    });

    wizardStore.clearState(memberId);
    await ctx.reply(t(lang, "sched_biweekly_set", { date: anchorDate }), { parse_mode: "Markdown" });
    return showStatus(ctx, financeService);
  }

  // Step: awaiting twice monthly second day
  if (wizard.step === "awaiting_twice_second_day") {
    const num = parseInt(text.replace(/\D/g, ""), 10);
    if (isNaN(num) || num < 1 || num > 31) {
      await ctx.reply(t(lang, "wizard_invalid_day"), { parse_mode: "Markdown" });
      return;
    }

    const incomeCents = wizard.data?.incomeCents || 5000000;
    const firstDay = wizard.data?.paydayDay || 1;

    await financeService.setIncome({
      userId,
      monthlyIncomeCents: incomeCents,
      language: lang,
      paydayScheduleType: "twice_monthly",
      paydayDayOfMonth: firstDay,
      paydaySecondDay: num,
    });

    wizardStore.clearState(memberId);
    await ctx.reply(t(lang, "sched_twice_set", { first: firstDay, second: num }), { parse_mode: "Markdown" });
    return showStatus(ctx, financeService);
  }

  // Step: awaiting extra income amount
  if (wizard.step === "awaiting_extra_income_amount") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_extra_income"), { parse_mode: "Markdown" });
      return;
    }

    const amountCents = Math.round(num * 100);
    wizardStore.setState(memberId, {
      step: "awaiting_extra_income_source",
      data: { amountCents },
    });

    await ctx.reply(t(lang, "wizard_extra_income_source"), { parse_mode: "Markdown" });
    return;
  }

  // Step: awaiting extra income source
  if (wizard.step === "awaiting_extra_income_source") {
    const source = text.trim() || t(lang, "extra_income_default_source");
    const amountCents = wizard.data?.amountCents || 0;
    wizardStore.clearState(memberId);

    await financeService.addExtraIncome({
      userId,
      amountCents,
      source,
    });

    const formatted = FinanceEngine.formatCents(amountCents, profile?.currency || "UAH");
    await ctx.reply(t(lang, "extra_income_added", { amount: formatted, source: escapeMarkdown(source) }), {
      parse_mode: "Markdown",
    });
    return showStatus(ctx, financeService);
  }

  // Step: awaiting goal name
  if (wizard.step === "awaiting_goal_name") {
    const name = text.replace(/[*_`]/g, "").trim();
    if (!name) {
      await ctx.reply(t(lang, "wizard_goal_name_required"));
      return;
    }

    wizardStore.setState(memberId, {
      step: "awaiting_goal_target",
      data: { name },
    });

    await ctx.reply(t(lang, "wizard_goal_target_prompt", { name: escapeMarkdown(name) }), {
      parse_mode: "Markdown",
    });
    return;
  }

  // Step: awaiting goal target
  if (wizard.step === "awaiting_goal_target") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_goal_target"), { parse_mode: "Markdown" });
      return;
    }

    const name = wizard.data?.name || "Goal";
    const targetAmountCents = Math.round(num * 100);
    wizardStore.clearState(memberId);

    await financeService.createGoal({
      userId,
      name,
      targetAmountCents,
    });

    await ctx.reply(t(lang, "goal_created", { name: escapeMarkdown(name) }), { parse_mode: "Markdown" });
    return showGoals(ctx, financeService);
  }

  // Step: awaiting goal deposit amount
  if (wizard.step === "awaiting_goal_deposit_amount") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_deposit"), { parse_mode: "Markdown" });
      return;
    }

    const goalId = wizard.data?.goalId;
    if (!goalId) {
      wizardStore.clearState(memberId);
      return;
    }

    const amountCents = Math.round(num * 100);
    wizardStore.clearState(memberId);

    const updated = await financeService.depositToGoal(goalId, userId, amountCents);
    const formatted = FinanceEngine.formatCents(amountCents, profile?.currency || "UAH");

    if (updated) {
      await ctx.reply(t(lang, "goal_deposited", { amount: formatted, name: escapeMarkdown(updated.name) }), {
        parse_mode: "Markdown",
      });
    }
    return showGoals(ctx, financeService);
  }

  // Step: awaiting fixed obligation name
  if (wizard.step === "awaiting_fixed_name") {
    const name = text.replace(/[*_`]/g, "").trim();
    if (name.length === 0) {
      await ctx.reply(t(lang, "wizard_fixed_name_required"));
      return;
    }

    wizardStore.setState(memberId, {
      step: "awaiting_fixed_amount",
      data: { name },
    });

    await ctx.reply(t(lang, "wizard_fixed_amount_prompt", { name: escapeMarkdown(name) }), {
      parse_mode: "Markdown",
    });
    return;
  }

  // Step: awaiting fixed obligation amount
  if (wizard.step === "awaiting_fixed_amount") {
    const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
    if (isNaN(num) || num <= 0) {
      await ctx.reply(t(lang, "wizard_invalid_fixed_amount"), { parse_mode: "Markdown" });
      return;
    }

    const name = wizard.data?.name || "Bill";
    const amountCents = Math.round(num * 100);
    wizardStore.clearState(memberId);

    const tempId = `fix_${Date.now()}_${userId}`;
    wizardStore.setTemp(tempId, {
      userId,
      name,
      amountCents,
    });

    await ctx.reply(t(lang, "wizard_fixed_category_prompt", { name: escapeMarkdown(name) }), {
      parse_mode: "Markdown",
      reply_markup: createCategoryPickerKeyboard(tempId, lang),
    });
    return;
  }

  return NOT_A_WIZARD_STEP;
}
