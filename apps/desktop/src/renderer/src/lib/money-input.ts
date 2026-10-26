/** Accepts "48 000", "48000,50" and "48000.5"; returns minor units, or null when it is not an amount. */
export function parseAmountCents(text: string): number | null {
  const normalized = text.replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents > 0 ? cents : null;
}
