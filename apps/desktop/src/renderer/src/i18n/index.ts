import { createI18n } from "vue-i18n";
import type { Language } from "@shared/domain";
import { en, type Messages } from "./en";
import { ru } from "./ru";
import { uk } from "./uk";

export const messages: Record<Language, Messages> = { uk, ru, en };

/** Picks `one | few | many` for Ukrainian and Russian (1 день, 2 дні, 5 днів). */
function slavicPlural(choice: number): number {
  const n = Math.abs(choice) % 100;
  const last = n % 10;
  if (n > 10 && n < 20) return 2;
  if (last === 1) return 0;
  if (last >= 2 && last <= 4) return 1;
  return 2;
}

/** English has two forms; the third slot repeats the plural. */
function englishPlural(choice: number): number {
  return Math.abs(choice) === 1 ? 0 : 1;
}

export const i18n = createI18n({
  legacy: false,
  locale: "uk",
  fallbackLocale: "en",
  messages,
  pluralRules: { uk: slavicPlural, ru: slavicPlural, en: englishPlural },
  missingWarn: false,
  fallbackWarn: false,
});

export function applyLanguage(language: Language): void {
  i18n.global.locale.value = language;
  document.documentElement.lang = language;
  // The window and taskbar title: "Бублик" in Ukrainian and Russian, "Bublik" in English.
  document.title = i18n.global.t("app.name");
}

/** Translates an error code, falling back to the technical message. */
export function errorText(code: string, message?: string): string {
  const key = `errors.${code}`;
  const t = i18n.global.t;
  return i18n.global.te(key) ? t(key) : (message ?? t("errors.internalError"));
}
