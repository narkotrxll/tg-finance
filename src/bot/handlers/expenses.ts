import { householdIdOf, memberIdOf } from "../household-context.js";
import { Context } from "grammy";
import { FinanceService } from "../../engine/service.js";
import { parseExpenseIntent } from "../../llm/parser.js";
import { auditPurchaseIntent, consultFinancialMentor } from "../../llm/auditor.js";
import {
  createSafePurchaseKeyboard,
  createImpulseInitialKeyboard,
  createOnboardingKeyboard,
  createDialogueKeyboard,
} from "../keyboards.js";
import { CooldownManager } from "../../scheduler/cooldown.js";
import { wizardStore } from "../wizard.js";
import { dialogueManager } from "../../llm/session.js";
import {
  showStatus,
  showStats,
  showGoals,
  showDebts,
  showObligations,
  showHistory,
  showSettings,
  startAddFixedWizard,
  startAddExtraIncomeWizard,
  showIncomeOverview,
} from "./commands.js";
import { DATE_LOCALES, SupportedLanguage, escapeMarkdown, languageFromTelegram, t } from "../../i18n/translations.js";
import { FinanceEngine } from "../../engine/finance.js";
import { InlineKeyboard } from "grammy";
import { MonobankSyncScheduler } from "../../scheduler/monobank_sync.js";
import { OBLIGATIONS_BUTTON_LABELS, isMenuButton } from "./menu-buttons.js";
import { handleWizardStep } from "./wizard-steps.js";

export function registerExpenseHandler(
  bot: any,
  financeService: FinanceService,
  cooldownManager: CooldownManager,
  monobankScheduler?: MonobankSyncScheduler
) {
  bot.on("message:text", async (ctx: Context) => {
    const text = ctx.message?.text?.trim() || "";
    if (text.startsWith("/")) {
      return; // Handled by command handlers
    }

    const userId = householdIdOf(ctx);
    const memberId = memberIdOf(ctx);
    const chatId = String(ctx.chat?.id);
    const profile = await financeService.getProfile(userId);
    const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

    // 1. Main menu reply-keyboard buttons (labels in every language)
    if (isMenuButton(text, "menu_status")) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showStatus(ctx, financeService);
    }
    if (isMenuButton(text, "menu_analytics")) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showStats(ctx, financeService);
    }
    if (isMenuButton(text, "menu_goals")) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showGoals(ctx, financeService);
    }
    if (isMenuButton(text, "menu_debts")) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showDebts(ctx, financeService);
    }
    if (OBLIGATIONS_BUTTON_LABELS.includes(text)) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showObligations(ctx, financeService);
    }
    if (isMenuButton(text, "menu_add_expense")) {
      dialogueManager.clearSession(memberId);
      return startAddFixedWizard(ctx, financeService);
    }
    if (isMenuButton(text, "menu_add_income")) {
      dialogueManager.clearSession(memberId);
      // With cards linked, incomes arrive from the bank: show them instead of asking to type one
      if ((await financeService.getMonobankAccounts(userId)).some((a) => !a.isJar && a.isTracked)) {
        return showIncomeOverview(ctx, financeService);
      }
      return startAddExtraIncomeWizard(ctx, financeService);
    }
    if (isMenuButton(text, "menu_settings")) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showSettings(ctx, financeService);
    }
    if (isMenuButton(text, "menu_history")) {
      dialogueManager.clearSession(memberId);
      wizardStore.clearState(memberId);
      return showHistory(ctx, financeService);
    }

    // 2. Active multi-step wizard (income setup, goals, bills, Monobank token...)
    const wizard = wizardStore.getState(memberId);
    if (
      wizard &&
      (await handleWizardStep({ ctx, text, userId, lang, profile, wizard, financeService, monobankScheduler }))
    ) {
      return;
    }

    // 3. Normal Natural Language Expense Processing
    if (!profile) {
      await ctx.reply(t(lang, "status_not_setup"), {
        parse_mode: "Markdown",
        reply_markup: createOnboardingKeyboard(lang),
      });
      return;
    }

    // Phase A: Natural Language Intent & Entity Parsing
    const parsed = await parseExpenseIntent(text);
    if (!parsed) {
      return;
    }

    const telemetry = await financeService.getFinancialTelemetry(userId);
    if (!telemetry) {
      await ctx.reply(t(lang, "error_telemetry"));
      return;
    }

    // Fetch active debts and goals for enriched mentor context
    const allObligations = await financeService.getFixedObligations(userId);
    const activeDebts = allObligations
      .filter((o) => o.category === "debt")
      .map((d) => ({ name: d.name, amountCents: d.amount }));

    const allGoals = await financeService.getGoals(userId);
    const activeGoals = allGoals.map((g) => ({
      name: g.name,
      targetCents: g.targetAmount,
      currentCents: g.currentAmount,
    }));

    // Active Dialogue Session Handling
    const hasActiveSession = dialogueManager.hasActiveSession(memberId);
    const isExplicitExpense =
      parsed &&
      parsed.isExpense &&
      !parsed.isWhatIf &&
      !parsed.isAdvice &&
      !text.includes("?") &&
      !/^(ну|а|так|что|як|шо|как|если|якщо|то есть|подскажи|підкажи|посоветуй|порадь)/i.test(text);

    if (hasActiveSession) {
      if (isExplicitExpense) {
        // User explicitly wants to log a new real expense; terminate previous dialogue session
        dialogueManager.clearSession(memberId);
      } else {
        // Continue active multi-turn dialogue with Financial Mentor
        try {
          await ctx.replyWithChatAction("typing");
        } catch (e) {}

        const history = dialogueManager.getHistory(memberId);
        const advice = await consultFinancialMentor({
          query: text,
          telemetry,
          activeDebts,
          activeGoals,
          history,
        });

        dialogueManager.addMessage(memberId, "user", text);
        dialogueManager.addMessage(memberId, "assistant", advice);

        try {
          await ctx.reply(advice, {
            parse_mode: "Markdown",
            reply_markup: createDialogueKeyboard(lang),
          });
        } catch (markdownErr) {
          await ctx.reply(advice, {
            reply_markup: createDialogueKeyboard(lang),
          });
        }
        return;
      }
    }

    if (!parsed) {
      return;
    }

    // CASE 1: FINANCIAL CONSULTATION / ADVICE (Start dialogue session)
    if (parsed.isAdvice) {
      try {
        await ctx.replyWithChatAction("typing");
      } catch (e) {}

      const advice = await consultFinancialMentor({
        query: parsed.queryText || text,
        telemetry,
        activeDebts,
        activeGoals,
      });

      // Register session turn
      dialogueManager.addMessage(memberId, "user", parsed.queryText || text);
      dialogueManager.addMessage(memberId, "assistant", advice);

      try {
        await ctx.reply(advice, {
          parse_mode: "Markdown",
          reply_markup: createDialogueKeyboard(lang),
        });
      } catch (markdownErr) {
        await ctx.reply(advice, {
          reply_markup: createDialogueKeyboard(lang),
        });
      }
      return;
    }

    if (!parsed.isExpense || parsed.amountCents <= 0) {
      return;
    }

    // Deterministic Evaluation via isolated FinanceEngine
    const evalResult = await financeService.evaluateUserExpense(
      userId,
      parsed.amountCents
    );

    if (!evalResult) {
      await ctx.reply(t(lang, "error_telemetry"));
      return;
    }

    const { evaluation } = evalResult;

    // CASE 2: WHAT-IF SIMULATION (NO TRANSACTIONS SAVED, Start dialogue session)
    if (parsed.isWhatIf) {
      try {
        await ctx.replyWithChatAction("typing");
      } catch (e) {}
      const advice = await auditPurchaseIntent({
        item: parsed.item,
        evaluation,
        telemetry,
        activeDebts,
        activeGoals,
        isWhatIfSimulation: true,
      });

      // Register session turn
      dialogueManager.addMessage(memberId, "user", text);
      dialogueManager.addMessage(memberId, "assistant", advice);

      try {
        await ctx.reply(advice, {
          parse_mode: "Markdown",
          reply_markup: createDialogueKeyboard(lang),
        });
      } catch (markdownErr) {
        await ctx.reply(advice, {
          reply_markup: createDialogueKeyboard(lang),
        });
      }
      return;
    }

    // CASE 2: REGULAR EXPENSE LOGGING
    const pendingTx = await financeService.createPendingTransaction({
      userId,
      memberId,
      amountCents: parsed.amountCents,
      itemName: parsed.item,
      category: parsed.category,
    });

    // Card purchases arrive by themselves: typing the same one again would count it twice
    const sameOnCard = await financeService.findRecentCardPayment(userId, parsed.amountCents);
    if (sameOnCard) {
      await ctx.reply(
        t(lang, "manual_duplicate_warning", {
          merchant: escapeMarkdown(sameOnCard.itemName),
          amount: FinanceEngine.formatCents(sameOnCard.amount, telemetry.currency),
          time: sameOnCard.createdAt.toLocaleTimeString(DATE_LOCALES[lang], { hour: "2-digit", minute: "2-digit" }),
        }),
        {
          parse_mode: "Markdown",
          reply_markup: new InlineKeyboard()
            .text(t(lang, "manual_duplicate_keep"), `approve:${pendingTx.id}`)
            .row()
            .text(t(lang, "manual_duplicate_drop"), `dup:${pendingTx.id}`),
        }
      );
      return;
    }

    const auditVerdict = await auditPurchaseIntent({
      item: parsed.item,
      evaluation,
      telemetry,
      activeDebts,
      activeGoals,
      isWhatIfSimulation: false,
    });

    if (evaluation.isSafe) {
      // FLOW 1: Within Safe Limit
      await ctx.reply(auditVerdict, {
        parse_mode: "Markdown",
        reply_markup: createSafePurchaseKeyboard(pendingTx.id, lang),
      });
    } else {
      // FLOW 2: Exceeds Limit (Impulse Denial)
      await ctx.reply(auditVerdict, {
        parse_mode: "Markdown",
        reply_markup: createImpulseInitialKeyboard(
          pendingTx.id,
          pendingTx.amount,
          telemetry.currency,
          lang
        ),
      });

      // Schedule SQLite-backed 15-minute cool-down barrier
      await cooldownManager.scheduleCooldown({
        transactionId: pendingTx.id,
        userId,
        chatId,
      });
    }
  });
}
