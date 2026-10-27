/**
 * Turns the engine's telemetry into the summary the Today screen shows.
 *
 * The desktop app is used by one household, so the budget is the first profile in the
 * database. Picking between several households comes with the in-app setup.
 */
import type { FinanceService } from "@bublik/core/engine/service.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { spendingAmount } from "@bublik/core/engine/ledger.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import { currencyRates } from "@bublik/core/services/currency.js";
import type { BudgetSummary, Language } from "@shared/domain";
import { pendingPurchases } from "./impulse";

const RECENT_LIMIT = 6;

export async function buildBudgetSummary(
  finance: FinanceService,
  language: Language,
  now: Date = new Date()
): Promise<BudgetSummary | null> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return null;
  const telemetry = await finance.getFinancialTelemetry(profile.userId, now);
  if (!telemetry) return null;

  const lang: SupportedLanguage = language;
  // Declined impulse purchases and typos are not operations; the "kept" card counts the former.
  const recent = await finance.listTransactions(profile.userId, { limit: RECENT_LIMIT, hideCancelled: true });
  const bank = telemetry.bank;
  const cards = bank ? await cardTotals(finance, profile.userId) : null;

  return {
    currency: telemetry.currency,
    mode: telemetry.budgetMode,
    today: {
      limit: telemetry.dailySafeToSpend,
      spent: telemetry.todaySpent,
      remaining: telemetry.remainingToday,
    },
    payday: { date: telemetry.nextPayday.toISOString(), days: telemetry.daysUntilPayday },
    week: { spent: telemetry.weeklySpent, limit: telemetry.weeklyLimit },
    period: {
      spent: telemetry.totalSpentInPeriod,
      free: telemetry.freeDisposableIncome,
      remaining: telemetry.remainingFreeDisposable,
      shortfall: telemetry.shortfall,
    },
    bank: bank
      ? {
          onCards: bank.availableOnCards,
          onCardsTotal: cards?.total ?? 0,
          creditLimit: cards?.creditLimit ?? 0,
          reservedBills: bank.reservedObligations,
          savingsReserve: bank.savingsReserve,
          updatedAt: bank.dataUpdatedAt?.toISOString() ?? null,
        }
      : null,
    saved: telemetry.totalSavedCapital,
    streak: telemetry.streakCount,
    pending: await pendingPurchases(finance, profile.userId, language, now),
    recent: recent.map((tx) => {
      const category = tx.kind === "cash_withdrawal" ? "cash" : tx.category;
      const meta = FinanceEngine.getCategoryMeta(category, lang);
      return {
        id: tx.id,
        date: tx.createdAt.toISOString(),
        title: tx.itemName,
        category,
        categoryTitle: meta.title,
        icon: meta.icon,
        spending: spendingAmount(tx),
        amount: tx.amount,
        direction: tx.direction,
      };
    }),
  };
}

/**
 * What the counted cards hold with their credit limits, and those limits, in the budget's money:
 * own money on the cards (`onCards`) is the first minus the second, so it is negative while a
 * credit card is in use. Same accounts and rates as the engine's own sum.
 */
async function cardTotals(
  finance: FinanceService,
  householdId: string
): Promise<{ total: number; creditLimit: number }> {
  let total = 0;
  let creditLimit = 0;
  for (const account of await finance.getMonobankAccounts(householdId)) {
    if (account.isJar || !account.isTracked || account.balance === null) continue;
    const balance = currencyRates.toUah(account.balance, account.currencyCode);
    const limit = currencyRates.toUah(account.creditLimit || 0, account.currencyCode);
    if (balance === null || limit === null) continue;
    total += balance;
    creditLimit += limit;
  }
  return { total, creditLimit };
}
