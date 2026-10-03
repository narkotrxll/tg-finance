// Converts amounts on USD/EUR cards to hryvnias with Monobank's public rates (cached for an hour).
import { MonobankService, type MonobankCurrencyRate } from "./monobank.js";

export const UAH = 980;
const CACHE_MS = 60 * 60 * 1000;

class CurrencyRates {
  private rates = new Map<number, number>(); // currency code → UAH per 1 unit
  private fetchedAt = 0;
  private inFlight: Promise<void> | null = null;

  /** Loads rates if the cache is older than an hour. Never throws: old rates stay usable. */
  public async refresh(): Promise<void> {
    if (Date.now() - this.fetchedAt < CACHE_MS) return;
    if (!this.inFlight) {
      this.inFlight = MonobankService.getCurrencyRates()
        .then((list) => this.load(list))
        .catch((err) => console.warn("Currency rates unavailable:", err?.message || err))
        .finally(() => {
          this.inFlight = null;
        });
    }
    await this.inFlight;
  }

  public load(list: MonobankCurrencyRate[]): void {
    for (const r of list) {
      if (r.currencyCodeB !== UAH) continue;
      const rate = r.rateCross ?? (r.rateBuy && r.rateSell ? (r.rateBuy + r.rateSell) / 2 : undefined);
      if (rate && rate > 0) this.rates.set(r.currencyCodeA, rate);
    }
    this.fetchedAt = Date.now();
  }

  /** Minor units of `currencyCode` → UAH kopecks, or null when the rate is unknown. */
  public toUah(amountMinor: number, currencyCode: number): number | null {
    if (currencyCode === UAH) return amountMinor;
    const rate = this.rates.get(currencyCode);
    return rate ? Math.round(amountMinor * rate) : null;
  }
}

export const currencyRates = new CurrencyRates();
