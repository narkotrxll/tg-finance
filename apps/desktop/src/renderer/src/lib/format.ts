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

export function formatTime(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(FORMAT_LOCALES[language], { hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso)
  );
}

/** Local calendar day of a moment, for grouping operations ("2026-10-26"). */
export function dayKey(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "Сьогодні", "Вчора", then "субота, 24 жовтня" (with the year when it is not this one). */
export function formatDayHeading(iso: string, language: Language, now: Date = new Date()): string {
  const locale = FORMAT_LOCALES[language];
  const date = new Date(iso);
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / (24 * 60 * 60 * 1000));
  if (days === 0 || days === 1) {
    const text = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-days, "day");
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  }
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

/** "₴", "$", "zł": the sign shown next to an amount field. */
export function currencySymbol(currency: string, language: Language): string {
  const parts = new Intl.NumberFormat(FORMAT_LOCALES[language], {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(0);
  return parts.find((part) => part.type === "currency")?.value ?? currency;
}

/** A calendar day sent as "2026-10-26", read as that local day (not UTC midnight). */
export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

/** "26 жовт." for chart axes and tooltips; a month key (yyyy-mm) is "жовт." */
export function formatShortDay(day: string, language: Language): string {
  const options: Intl.DateTimeFormatOptions =
    day.length === 7 ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat(FORMAT_LOCALES[language], options).format(parseDay(day));
}

/** yyyy-mm-dd of a date in local time, as date inputs and day keys spell it. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "1–26 жовтня"; the year is added when the stretch is not all in this year. */
function formatRange(from: Date, to: Date, language: Language): string {
  const thisYear = new Date().getFullYear();
  const withYear = from.getFullYear() !== thisYear || to.getFullYear() !== thisYear;
  return new Intl.DateTimeFormat(FORMAT_LOCALES[language], {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
  }).formatRange(from, to);
}

/** A report's stretch from its ISO bounds. */
export function formatDateRange(fromIso: string, toIso: string, language: Language): string {
  return formatRange(new Date(fromIso), new Date(toIso), language);
}

/** A stretch of two local days (yyyy-mm-dd). */
export function formatDayRange(from: string, to: string, language: Language): string {
  return formatRange(parseDay(from), parseDay(to), language);
}

/** Axis ticks: "0", "800", "1,2 тис." (no currency sign; the chart says what it counts). */
export function formatCompact(cents: number, language: Language): string {
  return new Intl.NumberFormat(FORMAT_LOCALES[language], { notation: "compact", maximumFractionDigits: 1 }).format(
    cents / 100
  );
}

/** A round step for about `count` axis ticks: 1, 2, 2.5 or 5 times a power of ten, in whole currency units. */
export function niceStep(maxCents: number, count = 4): number {
  const units = Math.max(1, maxCents / 100 / count);
  const power = 10 ** Math.floor(Math.log10(units));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= units)!;
  return Math.round(step * power * 100);
}
