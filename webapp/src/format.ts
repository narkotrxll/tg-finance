// Money and dates in the budget's language.
import { language } from "./i18n";

const LOCALES = { ru: "ru-RU", uk: "uk-UA", en: "en-GB" } as const;
const SIGNS: Record<string, string> = { UAH: "₴", USD: "$", EUR: "€" };
let currency = "UAH";

export function setCurrency(code: string) {
  currency = code || "UAH";
}

function locale() {
  return LOCALES[language()];
}

/** 124000 → "1 240 ₴". Kopecks only when asked (details) or for amounts under 10. */
export function money(cents: number, options: { sign?: boolean; exact?: boolean } = {}): string {
  const value = Math.abs(cents) / 100;
  const exact = options.exact || (value > 0 && value < 10 && !Number.isInteger(value));
  const number = new Intl.NumberFormat(locale(), {
    minimumFractionDigits: exact && !Number.isInteger(value) ? 2 : 0,
    maximumFractionDigits: exact ? 2 : 0,
  }).format(value);
  const sign = cents < 0 ? "−" : options.sign && cents > 0 ? "+" : "";
  return `${sign}${number} ${SIGNS[currency] || currency}`;
}

/** Compact axis label: 1 200 → "1,2 тыс." / "1.2K". */
export function compactMoney(cents: number): string {
  return new Intl.NumberFormat(locale(), { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function shortDate(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(date);
}

export function longDate(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "long" }).format(date);
}

export function time(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(date);
}

export function weekday(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(date);
}

export function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}
