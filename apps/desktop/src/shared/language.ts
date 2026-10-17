import { LANGUAGES, type Language } from "./domain";

/**
 * The UI language: the saved choice, otherwise the first supported system language.
 * Ukrainian is the fallback, because the app is made for Ukrainian banks first.
 */
export function resolveLanguage(saved: Language | null, systemLanguages: readonly string[]): Language {
  if (saved !== null) return saved;
  for (const tag of systemLanguages) {
    const base = tag.toLowerCase().split("-")[0];
    const match = LANGUAGES.find((language) => language === base);
    if (match) return match;
  }
  return "uk";
}

/** BCP 47 tag for number and date formatting in each language. */
export const FORMAT_LOCALES: Record<Language, string> = { uk: "uk-UA", ru: "ru-UA", en: "en-GB" };
