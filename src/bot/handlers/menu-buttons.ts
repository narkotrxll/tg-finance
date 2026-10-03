import { translations } from "../../i18n/translations.js";

export type MenuKey =
  | "menu_status"
  | "menu_analytics"
  | "menu_goals"
  | "menu_debts"
  | "menu_add_expense"
  | "menu_add_income"
  | "menu_settings"
  | "menu_history";

// Labels from older versions of the reply keyboard — still sent by existing chats.
const LEGACY_MENU_LABELS: Partial<Record<MenuKey, string[]>> = {
  menu_status: ["📊 Статус"],
  menu_goals: ["🎯 Копилки"],
  menu_debts: ["💳 Долги"],
  menu_add_expense: ["➕ Добавить"],
  menu_add_income: ["💵 Доход"],
  menu_settings: ["⚙️ Настройки"],
  menu_history: ["📜 История"],
};
export const OBLIGATIONS_BUTTON_LABELS = ["📋 Obligations", "📋 Обязательства", "📋 Зобов'язання"];

/** True if the text is a main-menu button label in any supported language. */
export function isMenuButton(text: string, key: MenuKey): boolean {
  return (
    Object.values(translations).some((dict) => dict[key] === text) ||
    (LEGACY_MENU_LABELS[key]?.includes(text) ?? false)
  );
}

const CANCEL_WORDS = new Set(["cancel", "отмена", "отменить", "скасувати", "відміна"]);

/** True if the user wants to abort the current wizard ("cancel", "отмена", the ❌ button...). */
export function isCancelText(text: string): boolean {
  return (
    CANCEL_WORDS.has(text.trim().toLowerCase()) ||
    Object.values(translations).some((dict) => dict.btn_cancel === text)
  );
}
