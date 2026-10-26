import type { Language } from "./domain";
import { FORMAT_LOCALES } from "./language";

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
