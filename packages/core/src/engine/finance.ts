import {
  PaydayInfo,
  PaydayScheduleType,
  PurchaseEvaluation,
  PurchaseEvaluationSafe,
  PurchaseEvaluationImpulse,
  SavingsMode,
  DebtSnowballItem,
  DebtSnowballMilestone,
  DebtSnowballPlan,
} from "./types.js";
import { SupportedLanguage, TranslationDictionary, t } from "../i18n/translations.js";

export class FinanceEngine {
  /**
   * Clamps a day of month to the valid range for a given year and month.
   * Month is 0-indexed (0 = Jan, 1 = Feb, ...).
   */
  public static getValidDayOfMonth(year: number, month: number, targetDay: number): number {
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return Math.max(1, Math.min(targetDay, daysInMonth));
  }

  /**
   * Normalizes a Date to midnight (00:00:00.000).
   */
  public static normalizeToMidnight(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  }

  /**
   * Calculates exact integer days until the next payday and dates of the cycle.
   * Supports:
   * - 'monthly': fixed day of month
   * - 'last_day': end of calendar month (floating)
   * - 'twice_monthly': e.g. 15th and end of month or two designated days
   * - 'biweekly': exactly every 14 days starting from an anchor date
   */
  public static calculateDaysUntilPayday(
    currentDate: Date,
    paydayDayOfMonth?: number | null,
    options?: {
      scheduleType?: PaydayScheduleType;
      anchorDateStr?: string | null;
      secondDayOfMonth?: number | null;
    }
  ): PaydayInfo {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const currentDay = currentDate.getDate();
    const todayNormalized = this.normalizeToMidnight(currentDate);

    const explicitType = options?.scheduleType;
    let scheduleType: PaydayScheduleType =
      explicitType || (!paydayDayOfMonth || paydayDayOfMonth <= 0 ? "last_day" : "monthly");

    // ==========================================
    // 1. BIWEEKLY (EVERY 14 DAYS FROM ANCHOR DATE)
    // ==========================================
    if (scheduleType === "biweekly") {
      let anchorDate: Date;
      if (options?.anchorDateStr) {
        const parts = options.anchorDateStr.split("-").map((p) => parseInt(p, 10));
        anchorDate = this.normalizeToMidnight(new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1));
      } else {
        // Default anchor: 1st of current month
        anchorDate = this.normalizeToMidnight(new Date(year, month, 1));
      }

      const msPerDay = 1000 * 60 * 60 * 24;
      const msPer14Days = 14 * msPerDay;
      const diffFromAnchor = todayNormalized.getTime() - anchorDate.getTime();

      let periodIndex = Math.floor(diffFromAnchor / msPer14Days);
      let currentPeriodStartDate = new Date(anchorDate.getTime() + periodIndex * msPer14Days);
      let nextPaydayDate = new Date(currentPeriodStartDate.getTime() + msPer14Days);

      // If today is exactly nextPaydayDate or later, advance
      while (todayNormalized.getTime() >= nextPaydayDate.getTime()) {
        currentPeriodStartDate = nextPaydayDate;
        nextPaydayDate = new Date(currentPeriodStartDate.getTime() + msPer14Days);
      }

      const diffTime = nextPaydayDate.getTime() - todayNormalized.getTime();
      const daysRemaining = Math.max(1, Math.round(diffTime / msPerDay));

      return {
        daysRemaining,
        currentPeriodStartDate,
        nextPaydayDate,
        scheduleType: "biweekly",
      };
    }

    // ==========================================
    // 2. TWICE MONTHLY (E.G. 15th & LAST DAY / 1st & 15th)
    // ==========================================
    if (scheduleType === "twice_monthly") {
      const day1Raw = paydayDayOfMonth && paydayDayOfMonth > 0 ? paydayDayOfMonth : 15;
      const day2Raw = options?.secondDayOfMonth && options.secondDayOfMonth > 0 ? options.secondDayOfMonth : 0; // 0 = last day of month

      const d1 = this.getValidDayOfMonth(year, month, Math.min(day1Raw, day2Raw === 0 ? 31 : day2Raw));
      const d2 =
        day2Raw === 0
          ? new Date(year, month + 1, 0).getDate()
          : this.getValidDayOfMonth(year, month, Math.max(day1Raw, day2Raw));

      const firstPayday = new Date(year, month, Math.min(d1, d2), 0, 0, 0, 0);
      const secondPayday = new Date(year, month, Math.max(d1, d2), 0, 0, 0, 0);

      let currentPeriodStartDate: Date;
      let nextPaydayDate: Date;

      if (todayNormalized.getTime() < firstPayday.getTime()) {
        // Next is firstPayday, previous was secondPayday of last month
        const prevMonth = month === 0 ? 11 : month - 1;
        const prevYear = month === 0 ? year - 1 : year;
        const prevLastDay = new Date(prevYear, prevMonth + 1, 0).getDate();
        const prevSecondDayNum =
          day2Raw === 0 ? prevLastDay : this.getValidDayOfMonth(prevYear, prevMonth, Math.max(day1Raw, day2Raw));
        currentPeriodStartDate = new Date(prevYear, prevMonth, prevSecondDayNum, 0, 0, 0, 0);
        nextPaydayDate = firstPayday;
      } else if (todayNormalized.getTime() < secondPayday.getTime()) {
        // Today is between first and second
        currentPeriodStartDate = firstPayday;
        nextPaydayDate = secondPayday;
      } else {
        // Today is on or after secondPayday -> next is firstPayday of next month
        const nextMonth = month === 11 ? 0 : month + 1;
        const nextYear = month === 11 ? year + 1 : year;
        const nextFirstDayNum = this.getValidDayOfMonth(nextYear, nextMonth, Math.min(d1, d2));
        currentPeriodStartDate = secondPayday;
        nextPaydayDate = new Date(nextYear, nextMonth, nextFirstDayNum, 0, 0, 0, 0);
      }

      const diffTime = nextPaydayDate.getTime() - todayNormalized.getTime();
      const daysRemaining = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));

      return {
        daysRemaining,
        currentPeriodStartDate,
        nextPaydayDate,
        scheduleType: "twice_monthly",
      };
    }

    // ==========================================
    // 3. FLOATING / LAST DAY OF MONTH
    // ==========================================
    if (scheduleType === "last_day" || !paydayDayOfMonth || paydayDayOfMonth <= 0) {
      const currentPeriodStartDate = new Date(year, month, 1, 0, 0, 0, 0);
      const nextMonth = month === 11 ? 0 : month + 1;
      const nextYear = month === 11 ? year + 1 : year;
      const nextPaydayDate = new Date(nextYear, nextMonth, 1, 0, 0, 0, 0);

      const diffTime = nextPaydayDate.getTime() - todayNormalized.getTime();
      const daysRemaining = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));

      return {
        daysRemaining,
        currentPeriodStartDate,
        nextPaydayDate,
        isFloatingPayday: true,
        scheduleType: "last_day",
      };
    }

    // ==========================================
    // 4. MONTHLY FIXED DAY
    // ==========================================
    const currentMonthPaydayDay = this.getValidDayOfMonth(year, month, paydayDayOfMonth);
    const currentMonthPayday = new Date(year, month, currentMonthPaydayDay, 0, 0, 0, 0);

    let nextPaydayDate: Date;
    let currentPeriodStartDate: Date;

    if (currentDay < currentMonthPaydayDay) {
      nextPaydayDate = currentMonthPayday;
      const prevMonth = month === 0 ? 11 : month - 1;
      const prevYear = month === 0 ? year - 1 : year;
      const prevPaydayDay = this.getValidDayOfMonth(prevYear, prevMonth, paydayDayOfMonth);
      currentPeriodStartDate = new Date(prevYear, prevMonth, prevPaydayDay, 0, 0, 0, 0);
    } else {
      const nextMonth = month === 11 ? 0 : month + 1;
      const nextYear = month === 11 ? year + 1 : year;
      const nextPaydayDay = this.getValidDayOfMonth(nextYear, nextMonth, paydayDayOfMonth);
      nextPaydayDate = new Date(nextYear, nextMonth, nextPaydayDay, 0, 0, 0, 0);
      currentPeriodStartDate = currentMonthPayday;
    }

    const diffTime = nextPaydayDate.getTime() - todayNormalized.getTime();
    const daysRemaining = Math.max(1, Math.round(diffTime / (1000 * 60 * 60 * 24)));

    return {
      daysRemaining,
      currentPeriodStartDate,
      nextPaydayDate,
      isFloatingPayday: false,
      scheduleType: "monthly",
    };
  }

  /**
   * Deterministic Free Disposable Income:
   * Free Disposable = Base Income + Extra Incomes - Sum(Fixed Obligations) - Mandatory Savings
   * All values in integer cents.
   */
  public static calculateFreeDisposable(
    monthlyIncome: number,
    fixedObligationsSum: number,
    mandatorySavings: number = 0,
    extraIncomesSum: number = 0
  ): number {
    return monthlyIncome + extraIncomesSum - fixedObligationsSum - mandatorySavings;
  }

  /**
   * Deterministic Daily Safe To Spend (DSTS):
   * DSTS = Remaining Free Disposable Budget / Remaining Days Until Payday
   */
  public static calculateDailySafeToSpend(remainingFreeDisposable: number, daysRemaining: number): number {
    if (remainingFreeDisposable <= 0 || daysRemaining <= 0) {
      return 0;
    }
    return Math.floor(remainingFreeDisposable / daysRemaining);
  }

  /**
   * Deterministic Daily Budget and Savings Buffer calculation based on savings mode:
   * - 'normal': 100% of remaining free disposable allocated across remaining days. Buffer = 0.
   * - 'moderate': 15% of initial free disposable reserved to untouchable buffer. Remainder allocated to days.
   * - 'hardcore': 35% of initial free disposable reserved to untouchable buffer. Remainder allocated to days.
   * - 'custom': uses customDailyLimit (capped at max available). Buffer = remainingFreeDisposable - (limit * days).
   */
  public static calculateDailyBudgetAndBuffer(params: {
    freeDisposableTotal: number; // initial cycle free disposable
    remainingFreeDisposable: number; // after spent so far
    daysRemaining: number;
    savingsMode?: SavingsMode;
    customDailyLimitCents?: number | null;
  }): {
    dailyLimit: number;
    savingsBufferCents: number;
  } {
    const {
      freeDisposableTotal,
      remainingFreeDisposable,
      daysRemaining,
      savingsMode = "normal",
      customDailyLimitCents,
    } = params;

    if (remainingFreeDisposable <= 0 || daysRemaining <= 0) {
      return { dailyLimit: 0, savingsBufferCents: 0 };
    }

    const maxDailyLimit = Math.floor(remainingFreeDisposable / daysRemaining);

    if (savingsMode === "moderate") {
      const buffer = Math.max(0, Math.round(freeDisposableTotal * 0.15));
      const availableForDaily = Math.max(0, remainingFreeDisposable - buffer);
      const dailyLimit = Math.floor(availableForDaily / daysRemaining);
      return { dailyLimit, savingsBufferCents: buffer };
    }

    if (savingsMode === "hardcore") {
      const buffer = Math.max(0, Math.round(freeDisposableTotal * 0.35));
      const availableForDaily = Math.max(0, remainingFreeDisposable - buffer);
      const dailyLimit = Math.floor(availableForDaily / daysRemaining);
      return { dailyLimit, savingsBufferCents: buffer };
    }

    if (savingsMode === "custom" && customDailyLimitCents && customDailyLimitCents > 0) {
      const dailyLimit = Math.min(customDailyLimitCents, maxDailyLimit);
      const buffer = Math.max(0, remainingFreeDisposable - dailyLimit * daysRemaining);
      return { dailyLimit, savingsBufferCents: buffer };
    }

    // Default 'normal'
    return {
      dailyLimit: maxDailyLimit,
      savingsBufferCents: 0,
    };
  }

  /**
   * Deterministic Weekly metrics:
   * Weekly limit = Daily Limit * 7.
   * Weekly remaining = max(0, Weekly Limit - Weekly Spent).
   */
  public static calculateWeeklyMetrics(
    dailyLimit: number,
    weeklySpent: number = 0
  ): {
    weeklyLimit: number;
    weeklyRemaining: number;
  } {
    const weeklyLimit = Math.max(0, dailyLimit * 7);
    const weeklyRemaining = Math.max(0, weeklyLimit - weeklySpent);
    return { weeklyLimit, weeklyRemaining };
  }

  /**
   * Deterministic evaluation of an expense request.
   */
  public static evaluatePurchase(params: {
    purchaseAmount: number; // cents
    todayAllowance: number; // cents
    todaySpent: number; // cents
    remainingFreeDisposable: number; // cents
    daysRemaining: number;
    minimumDebtPayment: number; // cents
  }): PurchaseEvaluation {
    const { purchaseAmount, todayAllowance, todaySpent, remainingFreeDisposable, daysRemaining, minimumDebtPayment } =
      params;

    const remainingToday = Math.max(0, todayAllowance - todaySpent);

    // FLOW 1: Within Safe Limit
    if (purchaseAmount <= remainingToday) {
      const evaluation: PurchaseEvaluationSafe = {
        isSafe: true,
        purchaseAmount,
        todayAllowance,
        todaySpent,
        remainingToday,
        remainingTodayAfter: remainingToday - purchaseAmount,
        daysRemaining,
      };
      return evaluation;
    }

    // FLOW 2: Impulse Exceeds Limit
    const deficitDelta = purchaseAmount - remainingToday;
    const subsequentDays = Math.max(1, daysRemaining - 1);

    const newRemainingDisposable = remainingFreeDisposable - purchaseAmount;
    const newDsts = Math.max(0, Math.floor(newRemainingDisposable / subsequentDays));
    const dailyCut = Math.max(0, todayAllowance - newDsts);

    const debtRatio = minimumDebtPayment > 0 ? Number(((purchaseAmount / minimumDebtPayment) * 100).toFixed(1)) : null;

    const evaluation: PurchaseEvaluationImpulse = {
      isSafe: false,
      purchaseAmount,
      todayAllowance,
      todaySpent,
      remainingToday,
      deficitDelta,
      currentDsts: todayAllowance,
      newDsts,
      dailyCut,
      daysRemaining,
      subsequentDays,
      minimumDebtPayment,
      debtRatio,
    };

    return evaluation;
  }

  /**
   * Utility helper to format cents into clean display string with currency.
   */
  public static formatCents(cents: number, currency = "UAH"): string {
    const isNegative = cents < 0;
    const absCents = Math.abs(cents);
    const units = Math.floor(absCents / 100);
    const fraction = absCents % 100;

    const formattedUnits = units.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
    const fractionStr = fraction > 0 ? `.${fraction.toString().padStart(2, "0")}` : "";

    return `${isNegative ? "-" : ""}${formattedUnits}${fractionStr} ${currency}`;
  }

  /**
   * Renders a clean unicode progress bar.
   * e.g. [██████░░░░] 60%
   */
  public static renderProgressBar(percent: number, length = 10): string {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    const filledCount = Math.round((clamped / 100) * length);
    const emptyCount = length - filledCount;
    return `${"█".repeat(filledCount)}${"░".repeat(emptyCount)} ${clamped}%`;
  }

  /**
   * Mapping of categories to display emojis and localized names.
   */
  public static getCategoryMeta(category: string, lang: SupportedLanguage = "ru"): { icon: string; title: string } {
    // Titles live in src/i18n/locales (category_* keys)
    const map: Record<string, { icon: string; key: keyof TranslationDictionary }> = {
      fun_food: { icon: "🍔", key: "category_fun_food" },
      groceries: { icon: "🛒", key: "category_groceries" },
      electronics: { icon: "📱", key: "category_electronics" },
      transport: { icon: "🚕", key: "category_transport" },
      entertainment: { icon: "🎮", key: "category_entertainment" },
      clothes: { icon: "👕", key: "category_clothes" },
      clothing: { icon: "👕", key: "category_clothes" }, // older Monobank imports
      beauty: { icon: "💈", key: "category_beauty" },
      health: { icon: "💊", key: "category_health" },
      home: { icon: "🏠", key: "category_home" },
      housing_utilities: { icon: "💡", key: "category_housing_utilities" },
      subscriptions: { icon: "📺", key: "category_subscriptions" },
      pets: { icon: "🐾", key: "category_pets" },
      shopping: { icon: "🛍", key: "category_shopping" },
      general: { icon: "📦", key: "category_general" },
      saved: { icon: "💎", key: "category_saved" },
      transfers: { icon: "👥", key: "category_transfers" },
      cash: { icon: "💵", key: "category_cash" },
      loans: { icon: "🏦", key: "category_loans" },
      income: { icon: "💰", key: "category_income" },
      cashback: { icon: "🎁", key: "category_cashback" },
      savings: { icon: "🫙", key: "category_savings" },
      bills: { icon: "📌", key: "category_bills" },
    };

    const item = map[category];
    if (item) {
      return { icon: item.icon, title: t(lang, item.key) };
    }

    return { icon: "📌", title: category };
  }

  /**
   * Calculates a structured Debt Snowball or Avalanche elimination roadmap.
   * - Snowball: ranks debts by lowest balance (or monthly payment if balance unset) first for fast psychological momentum.
   * - Avalanche: ranks debts by highest balance (or monthly payment if balance unset) first to eliminate big burdens.
   */
  public static calculateDebtSnowballPlan(params: {
    debts: DebtSnowballItem[];
    freeDisposableIncomeCents: number;
    strategy?: "snowball" | "avalanche";
  }): DebtSnowballPlan {
    const { debts, freeDisposableIncomeCents, strategy = "snowball" } = params;

    // Clone debts to avoid mutation
    const sorted = [...debts].sort((a, b) => {
      // If totalBalance is present on both, compare balances
      const valA = a.totalBalance != null && a.totalBalance > 0 ? a.totalBalance : a.monthlyAmount;
      const valB = b.totalBalance != null && b.totalBalance > 0 ? b.totalBalance : b.monthlyAmount;

      return strategy === "snowball" ? valA - valB : valB - valA;
    });

    const totalMonthlyDebtCents = sorted.reduce((sum, d) => sum + d.monthlyAmount, 0);
    const totalDailyDebtBurdenCents = Math.round(totalMonthlyDebtCents / 30);

    const milestones: DebtSnowballMilestone[] = [];
    let cumulativeFreed = 0;

    for (let i = 0; i < sorted.length; i++) {
      const d = sorted[i];
      cumulativeFreed += d.monthlyAmount;
      const dailyBoost = Math.round(cumulativeFreed / 30);
      const newMonthlyDisposable = Math.max(0, freeDisposableIncomeCents + cumulativeFreed);

      milestones.push({
        step: i + 1,
        debtName: d.name,
        monthlyFreedCents: d.monthlyAmount,
        cumulativeFreedMonthlyCents: cumulativeFreed,
        dailyBudgetBoostCents: dailyBoost,
        newMonthlyDisposableCents: newMonthlyDisposable,
      });
    }

    const fullPayoffMonthlyBoostCents = totalMonthlyDebtCents;
    const fullPayoffDailyBoostCents = Math.round(fullPayoffMonthlyBoostCents / 30);

    const disposableIncomeJumpPercent =
      freeDisposableIncomeCents > 0
        ? Number(((fullPayoffMonthlyBoostCents / freeDisposableIncomeCents) * 100).toFixed(1))
        : 100;

    // Savings mode acceleration cushions:
    // In moderate mode (-15%), user reserves 15% of free disposable
    // In hardcore mode (-35%), user reserves 35% of free disposable
    const moderateCushion = Math.max(0, Math.round(freeDisposableIncomeCents * 0.15));
    const hardcoreCushion = Math.max(0, Math.round(freeDisposableIncomeCents * 0.35));

    return {
      debts: sorted,
      strategy,
      totalMonthlyDebtCents,
      totalDailyDebtBurdenCents,
      milestones,
      fullPayoffMonthlyBoostCents,
      fullPayoffDailyBoostCents,
      disposableIncomeJumpPercent,
      accelerationSavingsCents: {
        moderateMode: moderateCushion,
        hardcoreMode: hardcoreCushion,
      },
    };
  }
}
