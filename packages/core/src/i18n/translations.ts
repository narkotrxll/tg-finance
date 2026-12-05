import { en } from "./locales/en.js";
import { uk } from "./locales/uk.js";
import { ru } from "./locales/ru.js";

export type SupportedLanguage = "en" | "uk" | "ru";

export const DEFAULT_LANGUAGE: SupportedLanguage = "en";

/**
 * Every user-facing string of the bot. Values live in ./locales/<language>.ts.
 * `{name}` placeholders are filled in by t(); texts use Telegram legacy Markdown.
 */
export interface TranslationDictionary {
  // Main Menu Reply Keyboard
  menu_status: string;
  menu_analytics: string;
  menu_goals: string;
  menu_debts: string;
  menu_add_expense: string;
  menu_add_income: string;
  menu_settings: string;
  menu_history: string;

  // Settings Inline Buttons
  settings_title: string;
  settings_lang_btn: string;
  settings_mode_btn: string;
  settings_tz_btn: string;
  settings_digests_btn: string;
  settings_digests_on: string;
  settings_digests_off: string;
  settings_sched_btn: string;
  settings_back_status: string;
  settings_back_settings: string;

  // Savings Modes
  mode_normal_name: string;
  mode_moderate_name: string;
  mode_hardcore_name: string;
  mode_custom_name: string;
  savings_menu_title: string;
  savings_menu_desc_normal: string;
  savings_menu_desc_moderate: string;
  savings_menu_desc_hardcore: string;
  savings_menu_desc_custom: string;
  savings_mode_set_confirm: string;

  // Language Menu
  lang_menu_title: string;
  lang_set_confirm: string;

  // Dialogue
  dialogue_end_btn: string;
  dialogue_ended_msg: string;

  // Actions / Buttons
  btn_approve: string;
  btn_cancel_save: string;
  btn_undo: string;
  btn_override: string;
  btn_cancel: string;
  btn_add_fixed: string;
  btn_income: string;
  btn_refresh: string;
  btn_deposit: string;
  btn_create_goal: string;
  btn_delete: string;

  // Financial Status Screen
  status_title: string;
  status_not_setup: string;
  status_streak: string;
  status_payday_sched: string;
  status_days_remaining: string;
  status_daily_headline: string;
  status_daily_spend_now: string;
  status_spent_today: string;
  status_rem_today: string;
  status_savings_mode_note: string;
  status_weekly_headline: string;
  status_weekly_limit: string;
  status_weekly_spent: string;
  status_weekly_rem: string;
  status_cycle_headline: string;
  status_income: string;
  status_extra_income: string;
  status_obligations: string;
  status_free_disposable: string;
  status_spent_cycle: string;
  status_available_until_payday: string;
  status_saved_capital: string;

  // Schedule Names
  sched_monthly: string;
  sched_biweekly: string;
  sched_twice_monthly: string;
  sched_last_day: string;

  // Notifications & Wizards
  wizard_cancelled: string;
  wizard_custom_limit_prompt: string;
  wizard_custom_limit_success: string;
  wizard_custom_limit_warning: string;
  wizard_custom_limit_savings: string;
  undo_success: string;
  undo_not_found: string;
  impulse_saved_title: string;
  impulse_saved_body: string;
  approved_spent_title: string;
  approved_spent_body: string;
  override_title: string;
  override_body: string;

  // Debt Snowball & Avalanche
  debts_calc_btn: string;
  debts_snowball_title: string;
  debts_snowball_desc: string;
  debts_milestone_item: string;
  debts_freedom_title: string;
  debts_freedom_body: string;
  debts_acceleration_title: string;
  debts_acceleration_body: string;
  debts_strat_snowball: string;
  debts_strat_avalanche: string;
  debts_switch_strat_btn: string;
  btn_back_debts: string;
  btn_chart_refresh: string;

  // Visual Stats & Saved Capital
  stats_saved_card_title: string;
  stats_saved_impulses: string;
  stats_saved_buffer: string;
  stats_expenses_header: string;

  // Monobank Multi-Card Integration
  menu_monobank: string;
  mono_title: string;
  mono_desc: string;
  mono_no_cards: string;
  mono_cards_list: string;
  mono_card_item: string;
  mono_btn_add: string;
  mono_btn_sync: string;
  mono_btn_delete: string;
  mono_prompt_token: string;
  mono_invalid_token: string;
  mono_rate_limit: string;
  mono_prompt_label: string;
  mono_card_added_success: string;
  mono_select_card_delete: string;
  mono_card_deleted: string;
  mono_sync_rate_wait: string;
  mono_sync_completed: string;
  mono_notify_title: string;
  mono_notify_merchant: string;
  mono_notify_category: string;
  mono_notify_amount: string;
  mono_notify_dsts_left: string;

  // Monobank Credit & Installments Import
  debts_import_btn: string;
  debts_scan_title: string;
  debts_scan_desc: string;
  debts_scan_empty: string;
  debts_early_payment_hint: string;
  debts_btn_import_all: string;
  debts_btn_import_one: string;
  debts_btn_already_imported: string;
  debts_import_success: string;
  debts_import_all_success: string;
  debts_adjust_due_day_title: string;
  debts_adjust_due_day_desc: string;
  debts_btn_set_balance: string;
  debts_prompt_enter_balance: string;
  debts_balance_updated: string;
  debts_due_day_updated: string;

  // Access control & secrets hygiene
  auth_required: string;
  auth_success: string;
  auth_wrong_password: string;
  auth_locked: string;
  auth_callback_locked: string;
  access_denied: string;
  mono_token_message_deleted: string;

  // Cool-down barrier
  cooldown_expired: string;
  btn_still_declining: string;

  // Scheduled digests
  digest_morning_intro: string;
  digest_line_dsts: string;
  digest_line_weekly: string;
  digest_line_days: string;
  digest_line_mode: string;
  digest_line_streak: string;
  digest_line_goal: string;
  digest_morning_footer: string;
  digest_evening_intro: string;
  digest_line_spent: string;
  digest_within_limit: string;
  digest_over_limit: string;
  digest_evening_footer: string;

  // Start, help, language
  start_welcome: string;
  help_text: string;
  language_name: string;
  error_generic: string;

  // Analytics, goals, obligations
  stats_empty: string;
  stats_purchases_label: string;
  goals_empty: string;
  goals_title: string;
  goals_item: string;
  goals_footer: string;
  obligations_empty: string;
  obligations_title: string;
  obligations_day_label: string;
  obligations_delete_hint: string;

  // Debts screens
  debts_none: string;
  debts_title: string;
  debts_item: string;
  debts_footer: string;
  debts_no_mono_cards: string;
  debts_scanning: string;
  debts_scan_monthly: string;
  debts_scan_total: string;
  debts_scan_suggested_day: string;
  debts_scan_due_day: string;
  snowball_no_debts: string;

  // History
  history_empty: string;
  history_title: string;
  history_item: string;
  history_status_pending: string;
  history_status_purchased: string;
  history_status_saved: string;
  history_status_overdrive: string;
  history_status_undone: string;

  // Settings & wizards
  settings_summary: string;
  wizard_income_prompt: string;
  wizard_fixed_name_prompt: string;
  wizard_goal_name_prompt: string;
  wizard_extra_income_prompt: string;
  savings_active_header: string;
  savings_current_limit: string;
  savings_pick_prompt: string;

  // Monobank sync age
  sync_just_now: string;
  sync_minutes_ago: string;
  sync_hours_ago: string;

  // Inline-button reactions (callbacks)
  debts_import_all_note: string;
  debt_default_name: string;
  mono_sync_unavailable: string;
  tz_pick_title: string;
  tz_updated: string;
  digests_toggled_on: string;
  digests_toggled_off: string;
  sched_pick_day_prompt: string;
  sched_last_day_set: string;
  sched_biweekly_prompt: string;
  sched_twice_prompt: string;
  income_set_floating: string;
  income_set_day: string;
  session_expired: string;
  wizard_fixed_due_prompt: string;
  obligation_added_alert: string;
  obligation_added: string;
  obligation_deleted_alert: string;
  goal_deposit_prompt: string;
  goal_deleted_alert: string;
  tx_not_found: string;
  tx_already_processed: string;
  tx_approved_alert: string;
  tx_saved_alert: string;
  tx_override_alert: string;
  undo_alert: string;

  // Text-input wizards (expenses handler)
  wizard_invalid_limit: string;
  wizard_invalid_debt_balance: string;
  wizard_invalid_income: string;
  wizard_income_step2: string;
  wizard_invalid_date: string;
  sched_biweekly_set: string;
  wizard_invalid_day: string;
  sched_twice_set: string;
  wizard_invalid_extra_income: string;
  wizard_extra_income_source: string;
  extra_income_default_source: string;
  extra_income_added: string;
  wizard_goal_name_required: string;
  wizard_goal_target_prompt: string;
  wizard_invalid_goal_target: string;
  goal_created: string;
  wizard_invalid_deposit: string;
  goal_deposited: string;
  wizard_fixed_name_required: string;
  wizard_fixed_amount_prompt: string;
  wizard_invalid_fixed_amount: string;
  wizard_fixed_category_prompt: string;
  error_telemetry: string;

  // Spending categories
  category_fun_food: string;
  category_groceries: string;
  category_electronics: string;
  category_transport: string;
  category_entertainment: string;
  category_clothes: string;
  category_beauty: string;
  category_health: string;
  category_home: string;
  category_housing_utilities: string;
  category_subscriptions: string;
  category_pets: string;
  category_shopping: string;
  category_general: string;
  category_saved: string;
  chart_other: string;
  chart_total_spent: string;

  // Monobank defaults & detected loans
  mono_default_purchase: string;
  mono_card_default_name: string;
  credit_limit_name: string;
  credit_limit_desc: string;
  installment_name: string;
  loan_sense: string;
  loan_abank: string;
  pay_in_parts_name: string;
  installment_mono_name: string;

  // Keyboard buttons
  payday_floating_btn: string;
  day_btn: string;
  cat_debt_btn: string;
  cat_housing_btn: string;
  cat_utilities_btn: string;
  cat_sub_btn: string;
  tz_kyiv_btn: string;
  tz_warsaw_btn: string;
  tz_london_btn: string;
  tz_newyork_btn: string;
  tz_utc_btn: string;
  due_day_current_suffix: string;
  due_day_keep_btn: string;

  // Offline (no-AI) mentor answers
  verdict_header_sim: string;
  verdict_header_safe: string;
  verdict_header_over: string;
  verdict_streak: string;
  verdict_goal_note: string;
  verdict_safe_body: string;
  verdict_safe_outro: string;
  verdict_debt_section: string;
  verdict_goal_section: string;
  verdict_over_body: string;
  verdict_over_outro: string;
  consult_intro: string;
  consult_debts_header: string;
  consult_debt_line: string;
  consult_outro: string;

  // Instruction for the AI model: which language to answer in
  llm_language_instruction: string;

  // Monobank: balances, operation kinds, family
  category_transfers: string;
  category_cash: string;
  category_loans: string;
  category_income: string;
  category_cashback: string;
  category_bills: string;
  category_savings: string;
  bank_notify_expense: string;
  bank_notify_refund: string;
  bank_notify_cash: string;
  bank_notify_income: string;
  bank_notify_salary: string;
  bank_notify_savings_out: string;
  bank_notify_savings_in: string;
  bank_notify_obligation: string;
  bank_notify_remaining: string;
  bank_notify_category_limit: string;
  bank_notify_category_over: string;
  bank_notify_over_limit: string;
  mono_catchup_summary: string;
  btn_back: string;
  btn_tx_category: string;
  btn_tx_not_spending: string;
  btn_tx_obligation: string;
  btn_tx_salary: string;
  btn_tx_not_salary: string;
  btn_tx_not_income: string;
  btn_tx_kind_change: string;
  btn_tx_delete: string;
  btn_tx_delete_sure: string;
  tx_delete_confirm: string;
  tx_deleted: string;
  btn_tx_transfer_ours: string;
  btn_tx_savings: string;
  btn_tx_is_expense: string;
  btn_tx_is_income: string;
  tx_category_set: string;
  tx_kind_set_transfer: string;
  tx_kind_set_savings: string;
  tx_kind_set_back: string;
  tx_salary_set: string;
  tx_salary_unset: string;
  tx_obligation_set: string;
  salary_label_default: string;
  salary_label_member: string;
  payday_label: string;
  bstatus_today: string;
  bstatus_spent_today: string;
  bstatus_over: string;
  bstatus_until: string;
  bstatus_week: string;
  bstatus_on_cards: string;
  bstatus_reserved_bills: string;
  bstatus_bill_overdue: string;
  bstatus_savings_reserve: string;
  bstatus_income_expected: string;
  bstatus_free: string;
  bstatus_stale: string;
  mono_sync_down: string;
  mono_sync_restored: string;
  bstatus_short: string;
  status_shortfall: string;
  bstatus_buffer: string;
  bstatus_cash: string;
  bstatus_salary_hint: string;
  bstatus_btn_bills: string;
  obl_btn_mark_paid: string;
  obl_marked_paid: string;
  obligations_paid_legend: string;
  digest_line_bill_soon: string;
  digest_line_bill_overdue: string;
  digest_line_by_member: string;
  history_kind_expense: string;
  history_kind_refund: string;
  history_kind_income: string;
  history_kind_salary: string;
  history_kind_transfer: string;
  history_kind_savings: string;
  history_kind_cash: string;
  income_overview_title: string;
  income_overview_empty: string;
  income_overview_hint: string;
  income_btn_mark_salary: string;
  goal_btn_link_jar: string;
  goal_btn_unlink_jar: string;
  goal_pick_jar: string;
  goal_jar_linked: string;
  goal_jar_unlinked: string;
  goal_no_jars: string;
  menu_family: string;
  mono_btn_add_mine: string;
  mono_btn_tracking: string;
  mono_tracking_title: string;
  mono_not_tracked: string;
  mono_tracked_hint: string;
  mono_credit_used: string;
  mono_jars_found: string;
  mono_linked_success: string;
  mono_type_black: string;
  mono_type_white: string;
  mono_type_platinum: string;
  mono_type_iron: string;
  mono_type_fop: string;
  mono_type_yellow: string;
  mono_type_eaid: string;
  sync_pending: string;
  onboarding_btn_monobank: string;
  onboarding_btn_manual: string;
  family_title: string;
  family_solo_desc: string;
  family_members_header: string;
  family_unnamed: string;
  family_you_suffix: string;
  family_role_owner: string;
  family_role_member: string;
  family_alerts_current: string;
  family_alerts_all: string;
  family_alerts_large: string;
  family_alerts_off: string;
  family_alerts_saved: string;
  family_btn_alerts_all: string;
  family_btn_alerts_large: string;
  family_btn_alerts_off: string;
  family_btn_invite: string;
  family_btn_leave: string;
  family_btn_remove: string;
  family_only_owner_invites: string;
  family_invite_created: string;
  family_join_success: string;
  family_join_link_card: string;
  family_partner_joined: string;
  family_join_invalid: string;
  family_join_expired: string;
  family_join_used: string;
  family_join_own: string;
  family_join_has_members: string;
  family_left: string;
  family_removed: string;
  family_you_were_removed: string;
  manual_duplicate_warning: string;
  manual_duplicate_keep: string;
  manual_duplicate_drop: string;
  manual_duplicate_dropped: string;

  // Mini App
  webapp_menu_button: string;
  btn_open_app: string;
  webapp_intro: string;

  // Variable bills
  tx_obligation_set_variable: string;
  tx_obligation_also_linked: string;
  btn_tx_not_obligation: string;
  tx_obligation_unset: string;
  obl_variable_amount: string;
  obl_paid_partial: string;
}

export const translations: Record<SupportedLanguage, TranslationDictionary> = { en, uk, ru };

/** Locale used for dates (toLocaleDateString) in each language. */
export const DATE_LOCALES: Record<SupportedLanguage, string> = { en: "en-US", uk: "uk-UA", ru: "ru-RU" };

export function t(
  lang: SupportedLanguage = "en",
  key: keyof TranslationDictionary,
  params?: Record<string, string | number>
): string {
  const dict = translations[lang] || translations.en;
  let str = dict[key] || translations.en[key] || "";

  if (params) {
    for (const [paramKey, val] of Object.entries(params)) {
      // A replacer function keeps "$" in user text (e.g. "$100 gift") literal
      str = str.replace(new RegExp(`\\{${paramKey}\\}`, "g"), () => String(val));
    }
  }

  return str;
}

/**
 * Maps a Telegram `language_code` (e.g. "uk", "ru", "en-US") to a supported bot language.
 */
export function languageFromTelegram(code?: string | null): SupportedLanguage {
  const base = (code || "").toLowerCase().split("-")[0];
  return base in translations ? (base as SupportedLanguage) : DEFAULT_LANGUAGE;
}

/** "15" for whole minutes, "0.5" for fractional ones (e.g. COOLDOWN_MINUTES=0.5 in development). */
export function formatMinutes(minutes: number): string {
  return Number.isInteger(minutes) ? String(minutes) : String(Math.round(minutes * 10) / 10);
}

/** Escapes characters that would break Telegram legacy Markdown in user-provided text. */
export function escapeMarkdown(text: string): string {
  return text.replace(/([*_`[])/g, "\\$1");
}
