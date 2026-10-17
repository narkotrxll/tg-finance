import { FORMAT_LOCALES } from "@shared/language";
import type { Language } from "@shared/domain";

/**
 * Money from integer cents. Whole amounts drop the kopecks, so the big numbers stay calm;
 * `whole` rounds everything (for headlines and progress labels).
 */
export function formatMoney(cents: number, currency: string, language: Language, whole = false): string {
  const hasFraction = !whole && cents % 100 !== 0;
  return new Intl.NumberFormat(FORMAT_LOCALES[language], {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format((whole ? Math.round(cents / 100) * 100 : cents) / 100);
}

export function formatDayMonth(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(FORMAT_LOCALES[language], { day: "numeric", month: "long" }).format(new Date(iso));
}

export function formatLongDate(date: Date, language: Language): string {
  return new Intl.DateTimeFormat(FORMAT_LOCALES[language], { weekday: "long", day: "numeric", month: "long" }).format(
    date
  );
}

/** "14:05" today, "вчора, 19:15" yesterday, "12 жовт." before that. */
export function formatOperationTime(iso: string, language: Language, now: Date = new Date()): string {
  const date = new Date(iso);
  const locale = FORMAT_LOCALES[language];
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(date);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (date.getTime() >= startOfToday) return time;
  if (date.getTime() >= startOfToday - dayMs) {
    const yesterday = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-1, "day");
    return `${yesterday}, ${time}`;
  }
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(date);
}

/** "5 хвилин тому" for the bank data age. */
export function formatAgo(iso: string, language: Language, now: Date = new Date()): string {
  const minutes = Math.round((new Date(iso).getTime() - now.getTime()) / 60_000);
  const format = new Intl.RelativeTimeFormat(FORMAT_LOCALES[language], { numeric: "auto" });
  if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return format.format(hours, "hour");
  return format.format(Math.round(hours / 24), "day");
}
