/**
 * Debts: the monthly bills marked as debt, with what is left on each, the order to pay them
 * off in (smallest first or largest first, as the bot's snowball and avalanche), and the
 * credits and instalments the card history shows.
 */
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { DebtCandidate, DebtPlan, DebtStrategy } from "@shared/domain";
import { AppException } from "@shared/errors";

async function household(finance: FinanceService): Promise<string> {
  const [profile] = await finance.getAllProfiles();
  if (!profile) throw new AppException("noBudget", "There is no budget yet.");
  return profile.userId;
}

/** Debts in the order to pay them off; null when there are none. */
export async function debtPlan(
  finance: FinanceService,
  strategy: DebtStrategy,
  now = new Date()
): Promise<DebtPlan | null> {
  const [profile] = await finance.getAllProfiles();
  if (!profile) return null;
  const userId = profile.userId;
  const plan = await finance.getDebtSnowballPlan(userId, strategy);
  if (!plan || plan.debts.length === 0) return null;
  const sources = new Map((await finance.getFixedObligations(userId)).map((o) => [o.id, o.source]));
  const debts = plan.debts.map((debt) => {
    const balance = debt.totalBalance && debt.totalBalance > 0 ? debt.totalBalance : null;
    // At the current payment; a credit limit has no fixed payment, so no end date.
    const monthsLeft = balance !== null && debt.monthlyAmount > 0 ? Math.ceil(balance / debt.monthlyAmount) : null;
    return {
      id: debt.id,
      name: debt.name,
      monthly: debt.monthlyAmount,
      balance,
      monthsLeft,
      // The month of the last payment.
      paidOffBy:
        monthsLeft === null ? null : new Date(now.getFullYear(), now.getMonth() + monthsLeft - 1, 1).toISOString(),
      creditLimit: sources.get(debt.id) === "credit_limit",
    };
  });
  return {
    strategy,
    debts,
    totalMonthly: plan.totalMonthlyDebtCents,
    totalBalance: debts.reduce((sum, d) => sum + (d.balance ?? 0), 0),
    steps: plan.milestones.map((m) => ({
      name: m.debtName,
      freedMonthly: m.monthlyFreedCents,
      dailyBoost: m.dailyBudgetBoostCents,
    })),
    freeDaily: plan.fullPayoffDailyBoostCents,
    freePercent: plan.disposableIncomeJumpPercent,
  };
}

export async function setDebtBalance(finance: FinanceService, id: number, balanceCents: number): Promise<void> {
  const userId = await household(finance);
  const debt = (await finance.getFixedObligations(userId)).find((o) => o.id === id && o.category === "debt");
  if (!debt || !(await finance.updateFixedObligationBalance(id, userId, balanceCents))) {
    throw new AppException("notFound", "There is no such debt.");
  }
}

/** Credits and instalments seen in the last month of card payments, the ones not added yet first. */
export async function findCredits(finance: FinanceService): Promise<DebtCandidate[]> {
  const userId = await household(finance);
  const found = await finance.scanUserMonobankCredits(userId);
  return found
    .map((item) => ({
      id: item.id,
      name: item.name,
      card: item.cardLabel ?? null,
      monthly: item.monthlyAmountCents,
      balance: item.totalBalanceCents ?? null,
      dueDay: item.suggestedDueDay ?? item.dueDayOfMonth,
      added: item.isAlreadyImported === true,
    }))
    .sort((a, b) => Number(a.added) - Number(b.added));
}

/** Adds the found credits with these ids as debts; returns how many were added. */
export async function addCredits(finance: FinanceService, ids: string[]): Promise<number> {
  const userId = await household(finance);
  const wanted = new Set(ids);
  const found = (await finance.scanUserMonobankCredits(userId)).filter((i) => wanted.has(i.id) && !i.isAlreadyImported);
  return (await finance.importAllMonobankCredits(userId, found)).length;
}
