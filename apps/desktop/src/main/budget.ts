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
import type { BudgetSummary, Language } from "@shared/domain";

const RECENT_LIMIT = 6;
/** Declined impulse purchases and typos are not operations; the "kept" card counts the former. */
const isCancelled = (status: string) => status === "cancelled_saved" || status === "cancelled_mistake";

export async function buildBudgetSummary(
  finance: FinanceService,
  language: Language,
  now: Date = new Date()
): Promise<BudgetSummary | null> {
  const [profile] = await finance.getAllProfiles();
  if (!profile) return null;
  const telemetry = await finance.getFinancialTelemetry(profile.userId, now);
  if (!telemetry) return null;

  const lang: SupportedLanguage = language;
  const recent = (await finance.listTransactions(profile.userId, { limit: RECENT_LIMIT * 3 }))
    .filter((tx) => !isCancelled(tx.status))
    .slice(0, RECENT_LIMIT);
  const bank = telemetry.bank;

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
          reservedBills: bank.reservedObligations,
          savingsReserve: bank.savingsReserve,
          updatedAt: bank.dataUpdatedAt?.toISOString() ?? null,
        }
      : null,
    saved: telemetry.totalSavedCapital,
    streak: telemetry.streakCount,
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
