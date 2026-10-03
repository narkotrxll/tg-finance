import { householdIdOf, memberIdOf } from "../household-context.js";
import { CallbackQueryContext, Context, InlineKeyboard } from "grammy";
import { FinanceService } from "../../engine/service.js";
import { FinanceEngine } from "../../engine/finance.js";
import { CooldownManager } from "../../scheduler/cooldown.js";
import { MonobankSyncScheduler } from "../../scheduler/monobank_sync.js";
import { wizardStore } from "../wizard.js";
import {
  showStatus,
  showStats,
  showGoals,
  showObligations,
  showSettings,
  showLanguageMenu,
  startAddFixedWizard,
  startSetupIncomeWizard,
  startAddGoalWizard,
  showSavingsModeMenu,
  startCustomLimitWizard,
  showDebts,
  showDebtSnowball,
  showDetectedCreditsMenu,
  detectedCreditsCache,
  showMonobankMenu,
  startAddMonobankWizard,
  showMonobankDeleteMenu,
  showMonobankTrackingMenu,
  showFamily,
  createFamilyInvite,
  setPartnerAlerts,
  removeFamilyMember,
} from "./commands.js";
import { handleBankTxCallback } from "./bank-tx-callbacks.js";
import {
  createDueDayPickerKeyboard,
  createPaydayPickerKeyboard,
  createTimezoneKeyboard,
  createUndoKeyboard,
  createMainMenuKeyboard,
  createCreditDueDayKeyboard,
} from "../keyboards.js";
import { dialogueManager } from "../../llm/session.js";
import {
  SupportedLanguage,
  escapeMarkdown,
  languageFromTelegram,
  t,
  translations,
} from "../../i18n/translations.js";

export function registerCallbackHandlers(
  bot: any,
  financeService: FinanceService,
  cooldownManager: CooldownManager,
  monobankScheduler?: MonobankSyncScheduler
) {
  bot.on("callback_query:data", async (ctx: CallbackQueryContext<Context>) => {
    const data = ctx.callbackQuery.data;
    if (!data) return;

    const userId = householdIdOf(ctx);
    const memberId = memberIdOf(ctx);
    const profile = await financeService.getProfile(userId);
    const lang = (profile?.language as SupportedLanguage) || languageFromTelegram(ctx.from?.language_code);

    // DIALOGUE SESSION TERMINATION
    if (data === "dialogue:end") {
      dialogueManager.clearSession(memberId);
      await ctx.answerCallbackQuery({ text: t(lang, "dialogue_end_btn") });
      try {
        await ctx.editMessageReplyMarkup({ reply_markup: undefined });
      } catch (e) {}
      await ctx.reply(t(lang, "dialogue_ended_msg"), {
        parse_mode: "Markdown",
      });
      return;
    }

    // CARD OPERATION BUTTONS (category, not spending, salary, bill)
    if (data.startsWith("btx:")) {
      return handleBankTxCallback(ctx, financeService, data, lang);
    }

    // FAMILY
    if (data === "menu:family") {
      await ctx.answerCallbackQuery();
      return showFamily(ctx, financeService);
    }
    if (data === "fam:invite") {
      await ctx.answerCallbackQuery();
      return createFamilyInvite(ctx, financeService);
    }
    if (data.startsWith("fam:alerts:")) {
      const mode = data.split(":")[2];
      if (mode === "all" || mode === "large" || mode === "off") {
        await ctx.answerCallbackQuery({ text: t(lang, "family_alerts_saved") });
        return setPartnerAlerts(ctx, financeService, mode);
      }
    }
    if (data.startsWith("fam:remove:")) {
      await ctx.answerCallbackQuery();
      return removeFamilyMember(ctx, financeService, data.split(":")[2]);
    }
    if (data === "fam:leave") {
      await ctx.answerCallbackQuery();
      return removeFamilyMember(ctx, financeService, memberId);
    }

    // BILL PAID WITHOUT A RECOGNIZED CARD PAYMENT
    if (data.startsWith("obl:paid:")) {
      const obligationId = parseInt(data.split(":")[2], 10);
      const ok = await financeService.bank.markObligationPaid(userId, obligationId);
      await ctx.answerCallbackQuery({ text: ok ? t(lang, "obl_marked_paid") : t(lang, "tx_not_found") });
      try {
        await ctx.deleteMessage();
      } catch (e) {}
      return showObligations(ctx, financeService);
    }

    // GOAL ↔ MONOBANK JAR
    if (data.startsWith("goal_jar:")) {
      const goalId = parseInt(data.split(":")[1], 10);
      const jars = (await financeService.getMonobankAccounts(userId)).filter((a) => a.isJar);
      await ctx.answerCallbackQuery();
      if (jars.length === 0) {
        await ctx.reply(t(lang, "goal_no_jars"), { parse_mode: "Markdown" });
        return;
      }
      const kb = new InlineKeyboard();
      for (const jar of jars) kb.text(`🫙 ${jar.accountName}`, `goal_jarset:${goalId}:${jar.id}`).row();
      kb.text(t(lang, "goal_btn_unlink_jar"), `goal_jarset:${goalId}:0`).row();
      kb.text(t(lang, "btn_back"), "menu:goals");
      try {
        await ctx.editMessageReplyMarkup({ reply_markup: kb });
      } catch (e) {
        await ctx.reply(t(lang, "goal_pick_jar"), { reply_markup: kb });
      }
      return;
    }
    if (data.startsWith("goal_jarset:")) {
      const [, goalIdStr, jarIdStr] = data.split(":");
      const jarId = parseInt(jarIdStr, 10);
      const goal = await financeService.linkGoalToJar(parseInt(goalIdStr, 10), userId, jarId > 0 ? jarId : null);
      await ctx.answerCallbackQuery({ text: goal ? t(lang, jarId > 0 ? "goal_jar_linked" : "goal_jar_unlinked") : t(lang, "tx_not_found") });
      return showGoals(ctx, financeService);
    }

    // MENU NAVIGATION BUTTONS (Clear active dialogue session)
    if (data.startsWith("menu:") || data.startsWith("goal:") || data.startsWith("wiz") || data.startsWith("set_lang:") || data.startsWith("mono:")) {
      dialogueManager.clearSession(memberId);
    }

    if (data === "menu:status") {
      await ctx.answerCallbackQuery();
      return showStatus(ctx, financeService);
    }
    if (data === "menu:obligations") {
      await ctx.answerCallbackQuery();
      return showObligations(ctx, financeService);
    }
    if (data === "menu:stats") {
      await ctx.answerCallbackQuery();
      return showStats(ctx, financeService);
    }
    if (data === "menu:goals") {
      await ctx.answerCallbackQuery();
      return showGoals(ctx, financeService);
    }
    if (data === "menu:add_fixed") {
      await ctx.answerCallbackQuery();
      return startAddFixedWizard(ctx, financeService);
    }
    if (data === "menu:setup_income") {
      await ctx.answerCallbackQuery();
      return startSetupIncomeWizard(ctx, financeService);
    }
    if (data === "menu:savings_mode") {
      await ctx.answerCallbackQuery();
      return showSavingsModeMenu(ctx, financeService);
    }
    if (data === "menu:language") {
      await ctx.answerCallbackQuery();
      return showLanguageMenu(ctx, financeService);
    }
    if (data === "menu:settings") {
      await ctx.answerCallbackQuery();
      return showSettings(ctx, financeService);
    }
    if (data === "menu:debts") {
      await ctx.answerCallbackQuery();
      return showDebts(ctx, financeService);
    }
    if (data.startsWith("debts:snowball")) {
      const parts = data.split(":");
      const strategy = (parts[2] as "snowball" | "avalanche") || "snowball";
      await ctx.answerCallbackQuery();
      return showDebtSnowball(ctx, financeService, strategy);
    }
    if (data === "debts:import_scan") {
      await ctx.answerCallbackQuery();
      return showDetectedCreditsMenu(ctx, financeService);
    }
    if (data === "debts:noop") {
      await ctx.answerCallbackQuery({ text: t(lang, "debts_btn_already_imported") });
      return;
    }
    if (data === "debts:import_all") {
      const cached = detectedCreditsCache.get(userId) || [];
      const unimported = cached.filter((c) => !c.isAlreadyImported);
      if (unimported.length === 0) {
        await ctx.answerCallbackQuery({ text: t(lang, "debts_btn_already_imported") });
        return showDebts(ctx, financeService);
      }
      const imported = await financeService.importAllMonobankCredits(userId, cached);
      for (const c of cached) {
        c.isAlreadyImported = true;
      }
      await ctx.answerCallbackQuery({
        text: t(lang, "debts_import_all_success", { count: imported.length }),
      });
      const note = "\n\n" + t(lang, "debts_import_all_note");
      await ctx.reply(
        t(lang, "debts_import_all_success", { count: imported.length }) + note,
        { parse_mode: "Markdown" }
      );
      return showDebts(ctx, financeService);
    }
    if (data.startsWith("debts:import_one:")) {
      const idx = parseInt(data.split(":")[2], 10);
      const cached = detectedCreditsCache.get(userId) || [];
      const item = cached[idx];
      if (!item || item.isAlreadyImported) {
        await ctx.answerCallbackQuery({ text: t(lang, "debts_btn_already_imported") });
        return showDebts(ctx, financeService);
      }
      const created = await financeService.importMonobankCredit(userId, item);
      item.isAlreadyImported = true;

      await ctx.answerCallbackQuery({
        text: t(lang, "debts_import_success", { name: item.name }),
      });

      const cleanName = item.name.replace(/([*_`\[])/g, "\\$1");
      const promptMsg =
        `${t(lang, "debts_import_success", { name: cleanName })}\n\n` +
        `${t(lang, "debts_adjust_due_day_desc", { currentDay: item.dueDayOfMonth })}`;

      await ctx.reply(promptMsg, {
        parse_mode: "Markdown",
        reply_markup: createCreditDueDayKeyboard(
          created.id,
          item.dueDayOfMonth,
          item.suggestedDueDay,
          lang
        ),
      });
      return;
    }
    if (data.startsWith("debts:due_pick:")) {
      const parts = data.split(":");
      const obligationId = parseInt(parts[2], 10);
      const day = parseInt(parts[3], 10);

      const updated = await financeService.updateFixedObligationDueDay(obligationId, userId, day);
      if (updated) {
        const obligation = (await financeService.getFixedObligations(userId)).find((o) => o.id === obligationId);
        const name = obligation?.name || t(lang, "debt_default_name");
        await ctx.answerCallbackQuery({
          text: t(lang, "debts_due_day_updated", { name, day }).replace(/\*/g, ""),
        });
        await ctx.reply(
          t(lang, "debts_due_day_updated", { name: escapeMarkdown(name), day }),
          { parse_mode: "Markdown" }
        );
      } else {
        await ctx.answerCallbackQuery();
      }
      return showDebts(ctx, financeService);
    }
    if (data.startsWith("debts:set_bal:")) {
      const obligationId = parseInt(data.split(":")[2], 10);
      const obligations = await financeService.getFixedObligations(userId);
      const target = obligations.find((o) => o.id === obligationId);
      const name = target?.name || t(lang, "debt_default_name");

      wizardStore.setState(memberId, {
        step: "awaiting_debt_balance",
        data: {
          obligationId,
          name,
        },
      });

      await ctx.answerCallbackQuery();
      const cleanName = name.replace(/([*_`\[])/g, "\\$1");
      await ctx.reply(
        t(lang, "debts_prompt_enter_balance", { name: cleanName }),
        { parse_mode: "Markdown" }
      );
      return;
    }

    // MONOBANK CALLBACKS
    if (data === "menu:monobank") {
      await ctx.answerCallbackQuery();
      return showMonobankMenu(ctx, financeService);
    }
    if (data === "mono:add") {
      await ctx.answerCallbackQuery();
      return startAddMonobankWizard(ctx, financeService);
    }
    if (data === "mono:tracking") {
      await ctx.answerCallbackQuery();
      return showMonobankTrackingMenu(ctx, financeService);
    }
    if (data.startsWith("mono:toggle:")) {
      const accountRowId = parseInt(data.split(":")[2], 10);
      const account = await financeService.getMonobankAccount(accountRowId, userId);
      if (account) {
        await financeService.bank.setAccountTracked(accountRowId, userId, !account.isTracked);
      }
      await ctx.answerCallbackQuery();
      return showMonobankTrackingMenu(ctx, financeService);
    }
    if (data === "mono:del_menu") {
      await ctx.answerCallbackQuery();
      return showMonobankDeleteMenu(ctx, financeService);
    }
    if (data.startsWith("mono:del:")) {
      const accountId = parseInt(data.split(":")[2], 10);
      const account = await financeService.getMonobankAccount(accountId, userId);
      if (account) {
        await financeService.removeMonobankAccount(accountId, userId);
        await ctx.answerCallbackQuery({
          text: t(lang, "mono_card_deleted", { label: account.accountName }),
        });
      } else {
        await ctx.answerCallbackQuery();
      }
      return showMonobankMenu(ctx, financeService);
    }
    if (data === "mono:sync") {
      if (!monobankScheduler) {
        await ctx.answerCallbackQuery({ text: t(lang, "mono_sync_unavailable"), show_alert: true });
        return;
      }
      const syncResult = await monobankScheduler.manualSyncUser(userId);
      if (!syncResult.success && syncResult.waitSeconds) {
        await ctx.answerCallbackQuery({
          text: t(lang, "mono_sync_rate_wait", { seconds: syncResult.waitSeconds }),
          show_alert: true,
        });
        return;
      }
      await ctx.answerCallbackQuery({
        text: t(lang, "mono_sync_completed", { count: syncResult.count }),
        show_alert: true,
      });
      return showMonobankMenu(ctx, financeService);
    }

    // SET LANGUAGE
    if (data.startsWith("set_lang:")) {
      const [, newLangStr] = data.split(":");
      const newLang: SupportedLanguage = newLangStr in translations ? (newLangStr as SupportedLanguage) : "en";
      await financeService.setLanguage(userId, newLang);

      await ctx.answerCallbackQuery({ text: t(newLang, "lang_set_confirm") });

      // Update bottom keyboard immediately with new language
      await ctx.reply(t(newLang, "lang_set_confirm"), {
        reply_markup: createMainMenuKeyboard(newLang),
      });

      // Show updated settings view
      return showSettings(ctx, financeService);
    }

    // SET SAVINGS MODE
    if (data.startsWith("set_mode:")) {
      const [, mode] = data.split(":");
      if (mode === "custom") {
        await ctx.answerCallbackQuery();
        return startCustomLimitWizard(ctx, financeService);
      }

      if (mode === "normal" || mode === "moderate" || mode === "hardcore") {
        await financeService.setSavingsMode(userId, mode, null);
        const modeLabel =
          mode === "normal"
            ? t(lang, "mode_normal_name")
            : mode === "moderate"
            ? t(lang, "mode_moderate_name")
            : t(lang, "mode_hardcore_name");

        await ctx.answerCallbackQuery({ text: t(lang, "savings_mode_set_confirm", { mode: modeLabel }) });
        return showSavingsModeMenu(ctx, financeService);
      }
    }

    if (data === "menu:pick_tz") {
      await ctx.answerCallbackQuery();
      try {
        await ctx.editMessageText(t(lang, "tz_pick_title"), {
          parse_mode: "Markdown",
          reply_markup: createTimezoneKeyboard(lang),
        });
      } catch (e) {}
      return;
    }

    // TOGGLE DIGESTS
    if (data === "toggle:digests") {
      if (profile) {
        const nextState = !profile.digestEnabled;
        await financeService.updateProfileSettings(userId, { digestEnabled: nextState });
        await ctx.answerCallbackQuery({
          text: t(lang, nextState ? "digests_toggled_on" : "digests_toggled_off"),
        });
        return showSettings(ctx, financeService);
      }
    }

    // SET TIMEZONE
    if (data.startsWith("set_tz:")) {
      const [, tz] = data.split(":");
      await financeService.updateProfileSettings(userId, { timezone: tz });
      const tzConfirm = t(lang, "tz_updated", { tz: escapeMarkdown(tz) });

      await ctx.answerCallbackQuery({ text: `${tz}` });
      try {
        await ctx.editMessageText(tzConfirm, {
          parse_mode: "Markdown",
        });
      } catch (e) {}
      return showSettings(ctx, financeService);
    }

    // WIZARD CANCEL
    if (data === "wiz:cancel") {
      wizardStore.clearState(memberId);
      await ctx.answerCallbackQuery({ text: t(lang, "wizard_cancelled") });
      try {
        await ctx.editMessageText(t(lang, "wizard_cancelled"));
      } catch (e) {}
      return;
    }

    // SCHEDULE TYPE PICKED
    if (data.startsWith("sched_pick:")) {
      const [, type, amountCentsStr] = data.split(":");
      const amountCents = parseInt(amountCentsStr, 10);
      await ctx.answerCallbackQuery();

      if (type === "monthly") {
        try {
          await ctx.editMessageText(t(lang, "sched_pick_day_prompt"), {
            reply_markup: createPaydayPickerKeyboard(amountCents, lang),
          });
        } catch (e) {}
        return;
      }

      if (type === "last_day") {
        await financeService.setIncome({
          userId,
          monthlyIncomeCents: amountCents,
          language: lang,
          paydayScheduleType: "last_day",
          paydayDayOfMonth: 0,
        });
        try {
          await ctx.editMessageText(t(lang, "sched_last_day_set"), {
            parse_mode: "Markdown",
          });
        } catch (e) {}
        return showStatus(ctx, financeService);
      }

      if (type === "biweekly") {
        wizardStore.setState(memberId, {
          step: "awaiting_biweekly_anchor",
          data: { incomeCents: amountCents },
        });

        try {
          await ctx.editMessageText(t(lang, "sched_biweekly_prompt"), { parse_mode: "Markdown" });
        } catch (e) {}
        return;
      }

      if (type === "twice_monthly") {
        wizardStore.setState(memberId, {
          step: "awaiting_twice_second_day",
          data: { incomeCents: amountCents, paydayDay: 1 },
        });

        try {
          await ctx.editMessageText(t(lang, "sched_twice_prompt"), { parse_mode: "Markdown" });
        } catch (e) {}
        return;
      }
    }

    // WIZARD: PAYDAY PICKED (Monthly fixed day)
    if (data.startsWith("wiz_payday:")) {
      const [, amountCentsStr, dayStr] = data.split(":");
      const amountCents = parseInt(amountCentsStr, 10);
      const paydayDay = parseInt(dayStr, 10);

      await financeService.setIncome({
        userId,
        monthlyIncomeCents: amountCents,
        language: lang,
        paydayScheduleType: paydayDay === 0 ? "last_day" : "monthly",
        paydayDayOfMonth: paydayDay,
      });

      const confirmText =
        paydayDay === 0
          ? t(lang, "income_set_floating")
          : t(lang, "income_set_day", { day: paydayDay });

      try {
        await ctx.editMessageText(confirmText, {
          parse_mode: "Markdown",
        });
      } catch (e) {}

      return showStatus(ctx, financeService);
    }

    // WIZARD: CATEGORY PICKED
    if (data.startsWith("wiz_cat:")) {
      const [, tempId, category] = data.split(":");
      const temp = wizardStore.getTemp(tempId);
      if (!temp) {
        const expiredMsg = t(lang, "session_expired");
        await ctx.answerCallbackQuery({ text: expiredMsg });
        return;
      }

      temp.category = category;
      wizardStore.setTemp(tempId, temp);

      await ctx.answerCallbackQuery();
      const step4Prompt = t(lang, "wizard_fixed_due_prompt", { name: escapeMarkdown(temp.name) });

      try {
        await ctx.editMessageText(step4Prompt, {
          parse_mode: "Markdown",
          reply_markup: createDueDayPickerKeyboard(tempId, lang),
        });
      } catch (e) {}
      return;
    }

    // WIZARD: DUE DAY PICKED (FINAL STEP)
    if (data.startsWith("wiz_due:")) {
      const [, tempId, dueDayStr] = data.split(":");
      const dueDay = parseInt(dueDayStr, 10);
      const temp = wizardStore.getTemp(tempId);

      if (!temp) {
        const expiredMsg = t(lang, "session_expired");
        await ctx.answerCallbackQuery({ text: expiredMsg });
        return;
      }

      await financeService.addFixedObligation({
        userId,
        name: temp.name,
        amountCents: temp.amountCents,
        category: temp.category,
        dueDayOfMonth: dueDay,
      });

      wizardStore.deleteTemp(tempId);
      await ctx.answerCallbackQuery({ text: t(lang, "obligation_added_alert") });

      const addedMsg = t(lang, "obligation_added", { name: escapeMarkdown(temp.name) });

      try {
        await ctx.editMessageText(addedMsg, { parse_mode: "Markdown" });
      } catch (e) {}

      return showObligations(ctx, financeService);
    }

    // DELETE FIXED OBLIGATION
    if (data.startsWith("del_fixed:")) {
      const [, idStr] = data.split(":");
      const id = parseInt(idStr, 10);

      const allObligations = await financeService.getFixedObligations(userId);
      const target = allObligations.find((o) => o.id === id);
      const isDebt = target?.category === "debt";

      await financeService.removeFixedObligation(id, userId);
      await ctx.answerCallbackQuery({ text: t(lang, "obligation_deleted_alert") });

      try {
        await ctx.deleteMessage();
      } catch (e) {}

      if (isDebt) {
        return showDebts(ctx, financeService);
      }
      return showObligations(ctx, financeService);
    }

    // GOALS: CREATE
    if (data === "goal:create") {
      await ctx.answerCallbackQuery();
      return startAddGoalWizard(ctx, financeService);
    }

    // GOALS: DEPOSIT
    if (data.startsWith("goal_dep:")) {
      const [, goalIdStr] = data.split(":");
      const goalId = parseInt(goalIdStr, 10);
      wizardStore.setState(memberId, {
        step: "awaiting_goal_deposit_amount",
        data: { goalId },
      });
      await ctx.answerCallbackQuery();
      await ctx.reply(t(lang, "goal_deposit_prompt"), { parse_mode: "Markdown" });
      return;
    }

    // GOALS: DELETE
    if (data.startsWith("goal_del:")) {
      const [, goalIdStr] = data.split(":");
      const goalId = parseInt(goalIdStr, 10);
      await financeService.deleteGoal(goalId, userId);
      await ctx.answerCallbackQuery({ text: t(lang, "goal_deleted_alert") });
      return showGoals(ctx, financeService);
    }

    // TRANSACTION UNDO
    if (data.startsWith("undo:")) {
      const [, txIdStr] = data.split(":");
      const txId = parseInt(txIdStr, 10);
      const reverted = await financeService.undoTransaction(txId, userId);

      if (!reverted) {
        await ctx.answerCallbackQuery({ text: t(lang, "undo_not_found") });
        return;
      }

      await ctx.answerCallbackQuery({ text: t(lang, "undo_alert") });
      const formatted = FinanceEngine.formatCents(reverted.amount, profile?.currency || "UAH");

      try {
        await ctx.editMessageText(
          `${ctx.callbackQuery.message?.text}\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━\n` +
            t(lang, "undo_success", { amount: formatted, item: escapeMarkdown(reverted.itemName) }),
          { parse_mode: "Markdown" }
        );
      } catch (e) {}
      return;
    }

    // TRANSACTION ACTIONS (APPROVE / CANCEL / OVERRIDE)
    const [action, txIdStr] = data.split(":");
    const txId = parseInt(txIdStr, 10);

    if (isNaN(txId)) {
      return;
    }

    const tx = await financeService.getTransaction(txId);
    if (!tx || tx.userId !== userId) {
      await ctx.answerCallbackQuery({ text: t(lang, "tx_not_found") });
      return;
    }

    const currency = profile?.currency || "UAH";
    const formattedAmount = FinanceEngine.formatCents(tx.amount, currency);

    // ACTION: DROP A TYPED DUPLICATE OF A CARD PAYMENT
    if (action === "dup") {
      await financeService.discardPendingTransaction(txId, userId);
      await ctx.answerCallbackQuery({ text: t(lang, "manual_duplicate_dropped") });
      try {
        await ctx.editMessageText(t(lang, "manual_duplicate_dropped"));
      } catch (e) {}
      return;
    }

    // ACTION: APPROVE
    if (action === "approve") {
      if (tx.status !== "pending_approval") {
        const alreadyAlert = t(lang, "tx_already_processed");
        await ctx.answerCallbackQuery({ text: alreadyAlert });
        return;
      }

      await financeService.approveTransaction(txId);
      const okAlert = t(lang, "tx_approved_alert");
      await ctx.answerCallbackQuery({ text: okAlert });

      try {
        await ctx.editMessageText(
          `${ctx.callbackQuery.message?.text}\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━\n` +
            `${t(lang, "approved_spent_title")}\n` +
            t(lang, "approved_spent_body", { amount: formattedAmount, item: escapeMarkdown(tx.itemName) }),
          {
            parse_mode: "Markdown",
            reply_markup: createUndoKeyboard(tx.id, lang),
          }
        );
      } catch (e) {}
      return;
    }

    // ACTION: CANCEL / SAVE CAPITAL
    if (action === "cancel") {
      if (tx.status !== "pending_approval") {
        const alreadyAlert = t(lang, "tx_already_processed");
        await ctx.answerCallbackQuery({ text: alreadyAlert });
        return;
      }

      await financeService.cancelTransactionAndSave(txId);
      await cooldownManager.cancelCooldown(txId);

      const telemetry = await financeService.getFinancialTelemetry(tx.userId);
      const totalSaved = telemetry
        ? FinanceEngine.formatCents(telemetry.totalSavedCapital, currency)
        : formattedAmount;

      const impulseAlert = t(lang, "tx_saved_alert");
      await ctx.answerCallbackQuery({ text: impulseAlert });

      try {
        await ctx.editMessageText(
          `${ctx.callbackQuery.message?.text}\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━\n` +
            `${t(lang, "impulse_saved_title")}\n` +
            t(lang, "impulse_saved_body", { amount: formattedAmount, item: escapeMarkdown(tx.itemName), total: totalSaved }),
          { parse_mode: "Markdown" }
        );
      } catch (e) {}
      return;
    }

    // ACTION: OVERRIDE IMPULSE
    if (action === "override") {
      if (tx.status !== "pending_approval") {
        const alreadyAlert = t(lang, "tx_already_processed");
        await ctx.answerCallbackQuery({ text: alreadyAlert });
        return;
      }

      await financeService.overrideImpulseTransaction(txId);
      const overrideAlert = t(lang, "tx_override_alert");
      await ctx.answerCallbackQuery({ text: overrideAlert });

      const telemetry = await financeService.getFinancialTelemetry(tx.userId);
      const newDsts = telemetry
        ? FinanceEngine.formatCents(telemetry.dailySafeToSpend, currency)
        : "0";

      try {
        await ctx.editMessageText(
          `${ctx.callbackQuery.message?.text}\n\n` +
            `━━━━━━━━━━━━━━━━━━━━━━\n` +
            `${t(lang, "override_title")}\n` +
            t(lang, "override_body", { amount: formattedAmount, item: escapeMarkdown(tx.itemName), newDsts }),
          {
            parse_mode: "Markdown",
            reply_markup: createUndoKeyboard(tx.id, lang),
          }
        );
      } catch (e) {}
      return;
    }
  });
}
