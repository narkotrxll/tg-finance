import { SupportedLanguage } from "../i18n/translations.js";

export type PaydayScheduleType = "monthly" | "last_day" | "twice_monthly" | "biweekly";

export interface PaydayCalculationParams {
  currentDate: Date;
  scheduleType?: PaydayScheduleType;
  paydayDayOfMonth?: number | null;
  anchorDateStr?: string | null; // e.g. "2026-09-01" for biweekly
  secondDayOfMonth?: number | null; // for twice_monthly
  timezone?: string;
}

export interface PaydayInfo {
  daysRemaining: number;
  currentPeriodStartDate: Date;
  nextPaydayDate: Date;
  isFloatingPayday?: boolean;
  scheduleType: PaydayScheduleType;
}

export interface PurchaseEvaluationSafe {
  isSafe: true;
  purchaseAmount: number; // in cents
  todayAllowance: number; // in cents
  todaySpent: number; // in cents
  remainingToday: number; // in cents
  remainingTodayAfter: number; // in cents
  daysRemaining: number;
}

export interface PurchaseEvaluationImpulse {
  isSafe: false;
  purchaseAmount: number; // in cents
  todayAllowance: number; // in cents
  todaySpent: number; // in cents
  remainingToday: number; // in cents
  deficitDelta: number; // in cents
  currentDsts: number; // in cents
  newDsts: number; // in cents
  dailyCut: number; // in cents
  daysRemaining: number;
  subsequentDays: number;
  minimumDebtPayment: number; // in cents
  debtRatio: number | null; // percentage e.g. 25.5%
}

export type PurchaseEvaluation = PurchaseEvaluationSafe | PurchaseEvaluationImpulse;

export type SavingsMode = "normal" | "moderate" | "hardcore" | "custom";

export interface FinancialTelemetry {
  currency: string;
  timezone: string;
  language: SupportedLanguage;
  monthlyIncome: number; // in cents
  extraIncomesInPeriod: number; // in cents
  mandatorySavings: number; // in cents
  savingsMode: SavingsMode;
  savingsBufferCents: number; // in cents
  customDailyLimit?: number | null; // in cents
  weeklyLimit: number; // in cents
  weeklySpent: number; // in cents
  weeklyRemaining: number; // in cents
  totalFixedObligations: number; // in cents
  freeDisposableIncome: number; // in cents
  totalSpentInPeriod: number; // in cents
  remainingFreeDisposable: number; // in cents
  /** How much money is missing until payday (0 when there is enough); `remainingFreeDisposable` stops at 0 and hides it. */
  shortfall: number; // in cents
  daysUntilPayday: number;
  nextPayday: Date;
  dailySafeToSpend: number; // in cents (DSTS)
  todaySpent: number; // in cents
  remainingToday: number; // in cents
  totalSavedCapital: number; // in cents
  totalDebtMinimums: number; // in cents
  streakCount: number;
  paydayScheduleType: PaydayScheduleType;
  isFloatingPayday?: boolean;
  /**
   * "balance": the limit comes from the real money on linked cards;
   * "income": from the monthly income typed in the setup (no cards linked).
   */
  budgetMode: "income" | "balance";
  /** Present in balance mode. */
  bank?: BankBudgetDetails;
  /** Today's spending per household member (Telegram ID → cents); manual entries without a member are "". */
  spentTodayByMember?: Record<string, number>;
}

export interface BankBudgetDetails {
  availableOnCards: number; // own money on tracked cards
  reservedObligations: number; // bills due before the binding date, not paid yet
  savingsReserve: number; // planned savings not moved to a jar yet this month
  bindingLabel: string; // whose salary / which payday the limit must last until
  salaryRecognized: boolean;
  unallocatedCash: number;
  upcomingIncomes: Array<{ label: string; amount: number; date: Date }>;
  upcomingObligations: Array<{ id?: number; label: string; amount: number; date: Date; overdue?: boolean }>;
  /** When the least recently synced tracked card was read from the bank (null before the first sync). */
  dataUpdatedAt: Date | null;
}

export interface CategoryStat {
  category: string;
  amountCents: number;
  percentage: number;
  count: number;
  sampleItems?: string[];
}

export interface GoalTelemetry {
  id: number;
  name: string;
  targetAmount: number;
  currentAmount: number;
  progressPercent: number;
}

export interface DebtSnowballItem {
  id: number;
  name: string;
  monthlyAmount: number; // in cents
  totalBalance?: number | null; // in cents
  dueDayOfMonth: number;
}

export interface DebtSnowballMilestone {
  step: number;
  debtName: string;
  monthlyFreedCents: number;
  cumulativeFreedMonthlyCents: number;
  dailyBudgetBoostCents: number;
  newMonthlyDisposableCents: number;
}

export interface DebtSnowballPlan {
  debts: DebtSnowballItem[];
  strategy: "snowball" | "avalanche";
  totalMonthlyDebtCents: number;
  totalDailyDebtBurdenCents: number;
  milestones: DebtSnowballMilestone[];
  fullPayoffMonthlyBoostCents: number;
  fullPayoffDailyBoostCents: number;
  disposableIncomeJumpPercent: number;
  accelerationSavingsCents: {
    moderateMode: number;
    hardcoreMode: number;
  };
}

