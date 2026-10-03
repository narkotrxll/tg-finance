import { InlineKeyboard, Keyboard } from "grammy";
import { FinanceEngine } from "../engine/finance.js";
import { FixedObligation, FinancialGoal, FinancialProfile, MonobankAccount } from "../db/schema.js";
import { SupportedLanguage, t, translations } from "../i18n/translations.js";
import { DetectedCreditItem } from "../services/monobank.js";

/**
 * Persistent Main Menu Keyboard (displayed at bottom of chat).
 */
export function createMainMenuKeyboard(lang: SupportedLanguage = "en"): Keyboard {
  return new Keyboard()
    .text(t(lang, "menu_status"))
    .text(t(lang, "menu_analytics"))
    .row()
    .text(t(lang, "menu_goals"))
    .text(t(lang, "menu_debts"))
    .row()
    .text(t(lang, "menu_add_expense"))
    .text(t(lang, "menu_add_income"))
    .row()
    .text(t(lang, "menu_settings"))
    .text(t(lang, "menu_history"))
    .resized()
    .persistent();
}

/**
 * Inline keyboard attached to the status dashboard.
 */
export function createStatusInlineKeyboard(lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "btn_add_fixed"), "menu:add_fixed")
    .text(t(lang, "btn_income"), "menu:setup_income")
    .row()
    .text(t(lang, "menu_goals"), "menu:goals")
    .text(t(lang, "menu_analytics"), "menu:stats")
    .row()
    .text(t(lang, "btn_refresh"), "menu:status");
}

/**
 * First-run choice: link Monobank (recommended, nothing to type) or enter the income by hand.
 */
export function createOnboardingKeyboard(lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "onboarding_btn_monobank"), "mono:add")
    .row()
    .text(t(lang, "onboarding_btn_manual"), "menu:setup_income");
}

/**
 * Inline keyboard for obligations list.
 */
export function createObligationsKeyboard(
  obligations: FixedObligation[],
  lang: SupportedLanguage = "en",
  unpaidIds: number[] = []
): InlineKeyboard {
  const kb = new InlineKeyboard();

  // "Already paid this month" for bills the bank import did not recognize
  for (const o of obligations.filter((x) => unpaidIds.includes(x.id))) {
    kb.text(t(lang, "obl_btn_mark_paid", { name: o.name }), `obl:paid:${o.id}`).row();
  }
  for (const o of obligations) {
    kb.text(`${t(lang, "btn_delete")}: ${o.name}`, `del_fixed:${o.id}`).row();
  }

  kb.text(t(lang, "btn_add_fixed"), "menu:add_fixed")
    .text(t(lang, "settings_back_status"), "menu:status");

  return kb;
}

/**
 * Interactive Payday schedule type selector.
 */
export function createPaydayScheduleKeyboard(amountCents: number, lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(`📅 ${t(lang, "sched_monthly")}`, `sched_pick:monthly:${amountCents}`)
    .row()
    .text(`🔄 ${t(lang, "sched_biweekly")}`, `sched_pick:biweekly:${amountCents}`)
    .row()
    .text(`🌓 ${t(lang, "sched_twice_monthly")}`, `sched_pick:twice_monthly:${amountCents}`)
    .row()
    .text(`📆 ${t(lang, "sched_last_day")}`, `sched_pick:last_day:${amountCents}`)
    .row()
    .text(t(lang, "btn_cancel"), "wiz:cancel");
}

/**
 * Interactive Payday picker buttons (for monthly fixed day).
 */
export function createPaydayPickerKeyboard(amountCents: number, lang: SupportedLanguage = "en"): InlineKeyboard {
  const kb = new InlineKeyboard();
  kb.text(t(lang, "payday_floating_btn"), `wiz_payday:${amountCents}:0`).row();

  const commonDays = [1, 5, 10, 15, 20, 25, 28, 30];

  for (let i = 0; i < commonDays.length; i++) {
    kb.text(t(lang, "day_btn", { day: commonDays[i] }), `wiz_payday:${amountCents}:${commonDays[i]}`);
    if ((i + 1) % 2 === 0) kb.row();
  }

  kb.row().text(t(lang, "btn_cancel"), "wiz:cancel");
  return kb;
}

/**
 * Category picker buttons (for adding fixed obligations).
 */
export function createCategoryPickerKeyboard(tempId: string, lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "cat_debt_btn"), `wiz_cat:${tempId}:debt`)
    .row()
    .text(t(lang, "cat_housing_btn"), `wiz_cat:${tempId}:housing`)
    .row()
    .text(t(lang, "cat_utilities_btn"), `wiz_cat:${tempId}:utilities`)
    .row()
    .text(t(lang, "cat_sub_btn"), `wiz_cat:${tempId}:sub`)
    .row()
    .text(t(lang, "btn_cancel"), "wiz:cancel");
}

/**
 * Due Day picker buttons (for fixed obligations).
 */
export function createDueDayPickerKeyboard(tempId: string, lang: SupportedLanguage = "en"): InlineKeyboard {
  const kb = new InlineKeyboard();
  const days = [1, 5, 10, 15, 20, 25];

  for (let i = 0; i < days.length; i++) {
    kb.text(t(lang, "day_btn", { day: days[i] }), `wiz_due:${tempId}:${days[i]}`);
    if ((i + 1) % 3 === 0) kb.row();
  }

  kb.row().text(t(lang, "btn_cancel"), "wiz:cancel");
  return kb;
}

export function createSafePurchaseKeyboard(transactionId: number, lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "btn_approve"), `approve:${transactionId}`)
    .row()
    .text(t(lang, "btn_cancel"), `cancel:${transactionId}`);
}

export function createImpulseInitialKeyboard(
  transactionId: number,
  amountCents: number,
  currency: string,
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const formatted = FinanceEngine.formatCents(amountCents, currency);
  return new InlineKeyboard().text(
    t(lang, "btn_cancel_save", { amount: formatted }),
    `cancel:${transactionId}`
  );
}

export function createImpulseExpiredKeyboard(transactionId: number, lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "btn_still_declining"), `cancel:${transactionId}`)
    .row()
    .text(t(lang, "btn_override"), `override:${transactionId}`);
}

/**
 * Inline button attached to confirmed purchase to allow 1-click Undo.
 */
export function createUndoKeyboard(transactionId: number, lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard().text(t(lang, "btn_undo"), `undo:${transactionId}`);
}

/**
 * Goals management keyboard.
 */
export function createGoalsKeyboard(
  goals: FinancialGoal[],
  currency: string,
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const kb = new InlineKeyboard();

  for (const g of goals) {
    const percent = g.targetAmount > 0 ? Math.round((g.currentAmount / g.targetAmount) * 100) : 0;
    if (g.jarAccountRef) {
      kb.text(`🫙 "${g.name}" (${percent}%)`, `goal_jar:${g.id}`).row();
    } else {
      kb.text(`${t(lang, "btn_deposit")} "${g.name}" (${percent}%)`, `goal_dep:${g.id}`)
        .text(t(lang, "goal_btn_link_jar"), `goal_jar:${g.id}`)
        .row();
    }
  }

  kb.text(t(lang, "btn_create_goal"), "goal:create").row();

  if (goals.length > 0) {
    for (const g of goals) {
      kb.text(`${t(lang, "btn_delete")}: ${g.name}`, `goal_del:${g.id}`).row();
    }
  }

  kb.text(t(lang, "settings_back_status"), "menu:status");
  return kb;
}

/**
 * Timezone selector keyboard.
 */
export function createTimezoneKeyboard(lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "tz_kyiv_btn"), "set_tz:Europe/Kyiv")
    .row()
    .text(t(lang, "tz_warsaw_btn"), "set_tz:Europe/Warsaw")
    .row()
    .text(t(lang, "tz_london_btn"), "set_tz:Europe/London")
    .row()
    .text(t(lang, "tz_newyork_btn"), "set_tz:America/New_York")
    .row()
    .text(t(lang, "tz_utc_btn"), "set_tz:UTC")
    .row()
    .text(t(lang, "btn_cancel"), "wiz:cancel");
}

/**
 * Language selector keyboard.
 */
export function createLanguageKeyboard(currentLang: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  // One button per locale in src/i18n/locales — new languages appear here automatically
  for (const [code, dict] of Object.entries(translations)) {
    kb.text(`${dict.language_name}${currentLang === code ? " ✓" : ""}`, `set_lang:${code}`).row();
  }
  const lang = (currentLang in translations ? currentLang : "en") as SupportedLanguage;
  return kb.text(t(lang, "settings_back_settings"), "menu:settings");
}

/**
 * Settings & Profile keyboard.
 */
export function createSettingsKeyboard(profile: FinancialProfile): InlineKeyboard {
  const lang = (profile.language as SupportedLanguage) || "en";
  const digestStatus = profile.digestEnabled ? t(lang, "settings_digests_on") : t(lang, "settings_digests_off");

  let modeName = t(lang, "mode_normal_name");
  if (profile.savingsMode === "moderate") modeName = t(lang, "mode_moderate_name");
  else if (profile.savingsMode === "hardcore") modeName = t(lang, "mode_hardcore_name");
  else if (profile.savingsMode === "custom") modeName = t(lang, "mode_custom_name");

  return new InlineKeyboard()
    .text(t(lang, "settings_lang_btn"), "menu:language")
    .row()
    .text(t(lang, "settings_mode_btn", { mode: modeName }), "menu:savings_mode")
    .row()
    .text(t(lang, "settings_tz_btn", { tz: profile.timezone }), "menu:pick_tz")
    .row()
    .text(t(lang, "settings_digests_btn", { status: digestStatus }), "toggle:digests")
    .row()
    .text(t(lang, "settings_sched_btn"), "menu:setup_income")
    .row()
    .text(t(lang, "menu_monobank"), "menu:monobank")
    .row()
    .text(t(lang, "menu_family"), "menu:family")
    .row()
    .text(t(lang, "settings_back_status"), "menu:status");
}

/**
 * Savings Mode & Limits Selection Keyboard.
 */
export function createSavingsModeKeyboard(currentMode: string, lang: SupportedLanguage = "en"): InlineKeyboard {
  const check = (mode: string) => (currentMode === mode ? " ✓" : "");

  return new InlineKeyboard()
    .text(`${t(lang, "mode_normal_name")}${check("normal")}`, "set_mode:normal")
    .row()
    .text(`${t(lang, "mode_moderate_name")}${check("moderate")}`, "set_mode:moderate")
    .row()
    .text(`${t(lang, "mode_hardcore_name")}${check("hardcore")}`, "set_mode:hardcore")
    .row()
    .text(`${t(lang, "mode_custom_name")}${check("custom")}`, "set_mode:custom")
    .row()
    .text(t(lang, "settings_back_settings"), "menu:settings");
}

/**
 * Interactive keyboard for an active dialogue session.
 */
export function createDialogueKeyboard(lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard().text(t(lang, "dialogue_end_btn"), "dialogue:end");
}

/**
 * Interactive keyboard for Debts screen with Snowball Calculator and management.
 */
export function createDebtsKeyboard(
  debts: FixedObligation[],
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const kb = new InlineKeyboard();

  kb.text(t(lang, "debts_import_btn"), "debts:import_scan").row();

  if (debts.length > 0) {
    kb.text(t(lang, "debts_calc_btn"), "debts:snowball:snowball").row();
  }

  for (const d of debts) {
    kb.text(`${t(lang, "btn_delete")}: ${d.name}`, `del_fixed:${d.id}`).row();
  }

  kb.text(t(lang, "btn_add_fixed"), "menu:add_fixed")
    .text(t(lang, "settings_back_status"), "menu:status");

  return kb;
}

/**
 * Keyboard for detected Monobank credit products and installments list.
 */
export function createDetectedCreditsKeyboard(
  credits: DetectedCreditItem[],
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const kb = new InlineKeyboard();

  const unimported = credits.filter((c) => !c.isAlreadyImported);

  if (unimported.length > 1) {
    kb.text(
      t(lang, "debts_btn_import_all", { count: unimported.length }),
      "debts:import_all"
    ).row();
  }

  for (let i = 0; i < credits.length; i++) {
    const c = credits[i];
    if (c.isAlreadyImported) {
      kb.text(`✓ ${c.name} (${t(lang, "debts_btn_already_imported")})`, `debts:noop`).row();
    } else {
      const amountStr = Math.round(c.monthlyAmountCents / 100);
      kb.text(
        `📥 ${c.name} (${amountStr} ₴)`,
        `debts:import_one:${i}`
      ).row();
    }
  }

  kb.text(t(lang, "btn_back_debts"), "menu:debts")
    .text(t(lang, "settings_back_status"), "menu:status");

  return kb;
}

/**
 * Fast 1-click recurring billing day selector with early-payment awareness.
 */
export function createCreditDueDayKeyboard(
  obligationId: number,
  currentDay: number,
  suggestedDay: number | undefined,
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const days = [1, 4, 5, 10, 15, 20, 25];

  let count = 0;
  for (const d of days) {
    const isCurrent = d === currentDay;
    const isSuggested = suggestedDay && d === suggestedDay;
    const label =
      t(lang, "day_btn", { day: d }) +
      (isSuggested ? " ⭐" : "") +
      (isCurrent ? t(lang, "due_day_current_suffix") : "");
    kb.text(label, `debts:due_pick:${obligationId}:${d}`);
    count++;
    if (count % 3 === 0) kb.row();
  }
  if (count % 3 !== 0) kb.row();

  // If currentDay is not in standard list, offer button to keep it
  if (!days.includes(currentDay)) {
    kb.text(t(lang, "due_day_keep_btn", { day: currentDay }), `debts:due_pick:${obligationId}:${currentDay}`).row();
  }

  kb.text(t(lang, "debts_btn_set_balance"), `debts:set_bal:${obligationId}`).row();
  kb.text(t(lang, "btn_back_debts"), "menu:debts");

  return kb;
}

/**
 * Interactive keyboard for Snowball / Avalanche view.
 */
export function createSnowballKeyboard(
  lang: SupportedLanguage = "en",
  strategy: "snowball" | "avalanche" = "snowball"
): InlineKeyboard {
  const targetStrat = strategy === "snowball" ? "avalanche" : "snowball";
  const targetLabel =
    strategy === "snowball"
      ? t(lang, "debts_strat_avalanche")
      : t(lang, "debts_strat_snowball");

  return new InlineKeyboard()
    .text(t(lang, "debts_switch_strat_btn", { strategy: targetLabel }), `debts:snowball:${targetStrat}`)
    .row()
    .text(t(lang, "btn_back_debts"), "menu:debts")
    .text(t(lang, "settings_back_status"), "menu:status");
}

/**
 * Keyboard for Analytics & Stats view.
 */
export function createStatsKeyboard(lang: SupportedLanguage = "en"): InlineKeyboard {
  return new InlineKeyboard()
    .text(t(lang, "btn_chart_refresh"), "menu:stats")
    .text(t(lang, "settings_back_status"), "menu:status");
}

/**
 * Monobank cards management keyboard.
 */
export function createMonobankKeyboard(
  accounts: MonobankAccount[],
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(t(lang, "mono_btn_add"), "mono:add")
    .text(t(lang, "mono_btn_sync"), "mono:sync")
    .row();

  if (accounts.some((a) => !a.isJar)) {
    kb.text(t(lang, "mono_btn_tracking"), "mono:tracking").row();
    kb.text(t(lang, "mono_btn_delete"), "mono:del_menu").row();
  }

  kb.text(t(lang, "settings_back_settings"), "menu:settings");
  return kb;
}

/**
 * Keyboard for selecting a Monobank card to delete.
 */
export function createMonobankDeleteKeyboard(
  accounts: MonobankAccount[],
  lang: SupportedLanguage = "en"
): InlineKeyboard {
  const kb = new InlineKeyboard();

  for (const acc of accounts) {
    const pan = acc.maskedPan ? ` (••${acc.maskedPan.slice(-4)})` : "";
    kb.text(`🗑️ ${acc.accountName}${pan}`, `mono:del:${acc.id}`).row();
  }

  kb.text(t(lang, "btn_cancel"), "menu:monobank");
  return kb;
}


