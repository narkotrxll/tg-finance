import { eq, and, or, gte, lte, desc, asc, sum, ne, inArray, notInArray, isNull } from "drizzle-orm";
import type { DatabaseInstance } from "../db/types.js";
import {
  financialProfile,
  fixedObligations,
  dailyBudgets,
  transactions,
  savedCapital,
  impulseCooldowns,
  authorizedUsers,
  financialGoals,
  extraIncomes,
  monobankAccounts,
  obligationPayments,
  categoryLimits,
  syncLease,
  FinancialProfile,
  FixedObligation,
  DailyBudget,
  Transaction,
  FinancialGoal,
  ExtraIncome,
  MonobankAccount,
} from "../db/schema.js";
import { FinanceEngine } from "./finance.js";
import {
  FinancialTelemetry,
  PurchaseEvaluation,
  PaydayScheduleType,
  CategoryStat,
  SavingsMode,
  DebtSnowballPlan,
  DebtSnowballItem,
  BankBudgetDetails,
} from "./types.js";
import { BankLedgerService } from "./bank_ledger.js";
import { HouseholdService } from "./household.js";
import { computeBalanceBudget, deriveIncomeStreams } from "./cashflow.js";
import { discretionaryAmount, isCounted, spendingByCategory, sumSpending } from "./ledger.js";
import { startOfLocalDay, startOfLocalWeek } from "./time.js";
import { SupportedLanguage, t } from "../i18n/translations.js";
import { MonobankService, DetectedCreditItem, MonobankStatementItem } from "../services/monobank.js";
import { decryptSecret, encryptSecret, isEncryptedSecret } from "../security/secrets.js";
import { normalizeMerchant } from "../services/bank_classifier.js";
import { currencyRates } from "../services/currency.js";

export class FinanceService {
  public readonly bank: BankLedgerService;
  public readonly household: HouseholdService;

  constructor(private db: DatabaseInstance) {
    this.bank = new BankLedgerService(db);
    this.household = new HouseholdService(db);
  }

  public async getProfile(userId: string): Promise<FinancialProfile | null> {
    const rows = await this.db.select().from(financialProfile).where(eq(financialProfile.userId, userId)).limit(1);
    return rows[0] || null;
  }

  public async getAllProfiles(): Promise<FinancialProfile[]> {
    return this.db.select().from(financialProfile);
  }

  /**
   * The one budget a single-budget program (the desktop app) works with. In the bot's database
   * a partner who joined a household may still have a profile of their own from before; that one
   * is no longer a budget.
   */
  public async getBudgetProfile(): Promise<FinancialProfile | null> {
    const profiles = await this.getAllProfiles();
    for (const profile of profiles) {
      if (await this.household.isActiveBudget(profile.userId)) return profile;
    }
    return profiles[0] ?? null;
  }

  public async getAllProfilesWithDigests(): Promise<FinancialProfile[]> {
    return this.db.select().from(financialProfile).where(eq(financialProfile.digestEnabled, true));
  }

  public async setIncome(params: {
    userId: string;
    monthlyIncomeCents: number;
    paydayDayOfMonth?: number | null;
    currency?: string;
    mandatorySavingsCents?: number;
    timezone?: string;
    paydayScheduleType?: PaydayScheduleType;
    paydayAnchorDate?: string | null;
    paydaySecondDay?: number | null;
    /** Used only when the profile is created; later changes go through setLanguage(). */
    language?: SupportedLanguage;
  }): Promise<FinancialProfile> {
    const {
      userId,
      monthlyIncomeCents,
      paydayDayOfMonth = 0,
      currency = "UAH",
      mandatorySavingsCents = 0,
      timezone = "Europe/Kyiv",
      paydayScheduleType = "monthly",
      paydayAnchorDate = null,
      paydaySecondDay = null,
    } = params;

    const existing = await this.getProfile(userId);
    if (existing) {
      const [updated] = await this.db
        .update(financialProfile)
        .set({
          monthlyIncome: monthlyIncomeCents,
          paydayDayOfMonth,
          currency,
          mandatorySavings: mandatorySavingsCents,
          timezone,
          paydayScheduleType,
          paydayAnchorDate,
          paydaySecondDay,
          updatedAt: new Date(),
        })
        .where(eq(financialProfile.userId, userId))
        .returning();
      return updated;
    } else {
      const [created] = await this.db
        .insert(financialProfile)
        .values({
          userId,
          monthlyIncome: monthlyIncomeCents,
          paydayDayOfMonth,
          currency,
          mandatorySavings: mandatorySavingsCents,
          timezone,
          paydayScheduleType,
          paydayAnchorDate,
          paydaySecondDay,
          language: params.language ?? "en",
          updatedAt: new Date(),
        })
        .returning();
      return created;
    }
  }

  /**
   * Creates a minimal profile when someone starts by linking cards: with balances the budget
   * needs no typed income, and the payday is learned from the first salary.
   */
  public async ensureProfile(userId: string, language: SupportedLanguage): Promise<FinancialProfile> {
    const existing = await this.getProfile(userId);
    if (existing) return existing;
    return this.setIncome({
      userId,
      monthlyIncomeCents: 0,
      paydayScheduleType: "last_day",
      paydayDayOfMonth: 0,
      language,
    });
  }

  public async updateProfileSettings(
    userId: string,
    updates: Partial<{
      timezone: string;
      currency: string;
      paydayScheduleType: PaydayScheduleType;
      paydayDayOfMonth: number;
      paydayAnchorDate: string | null;
      paydaySecondDay: number | null;
      digestEnabled: boolean;
      savingsMode: SavingsMode;
      customDailyLimit: number | null;
      language: SupportedLanguage;
    }>
  ): Promise<FinancialProfile | null> {
    const [updated] = await this.db
      .update(financialProfile)
      .set({
        ...updates,
        updatedAt: new Date(),
      })
      .where(eq(financialProfile.userId, userId))
      .returning();
    return updated || null;
  }

  public async setSavingsMode(
    userId: string,
    savingsMode: SavingsMode,
    customDailyLimitCents?: number | null
  ): Promise<FinancialProfile | null> {
    return this.updateProfileSettings(userId, {
      savingsMode,
      customDailyLimit: customDailyLimitCents ?? null,
    });
  }

  public async setLanguage(userId: string, language: SupportedLanguage): Promise<FinancialProfile | null> {
    return this.updateProfileSettings(userId, { language });
  }

  public async addFixedObligation(params: {
    userId: string;
    name: string;
    amountCents: number;
    category: "debt" | "housing" | "utilities" | "sub";
    dueDayOfMonth?: number;
    totalBalanceCents?: number | null;
    source?: FixedObligation["source"];
    matchPattern?: string | null;
  }): Promise<FixedObligation> {
    const [created] = await this.db
      .insert(fixedObligations)
      .values({
        userId: params.userId,
        name: params.name,
        amount: params.amountCents,
        category: params.category,
        dueDayOfMonth: params.dueDayOfMonth || 1,
        totalBalance: params.totalBalanceCents ?? null,
        source: params.source ?? "manual",
        matchPattern: params.matchPattern ?? null,
      })
      .returning();
    return created;
  }

  public async updateFixedObligationBalance(id: number, userId: string, totalBalanceCents: number): Promise<boolean> {
    const result = await this.db
      .update(fixedObligations)
      .set({ totalBalance: totalBalanceCents })
      .where(and(eq(fixedObligations.id, id), eq(fixedObligations.userId, userId)))
      .returning();
    return result.length > 0;
  }

  public async updateFixedObligationDueDay(id: number, userId: string, dueDayOfMonth: number): Promise<boolean> {
    const result = await this.db
      .update(fixedObligations)
      .set({ dueDayOfMonth })
      .where(and(eq(fixedObligations.id, id), eq(fixedObligations.userId, userId)))
      .returning();
    return result.length > 0;
  }

  public async getFixedObligations(userId: string): Promise<FixedObligation[]> {
    return this.db.select().from(fixedObligations).where(eq(fixedObligations.userId, userId));
  }

  public async removeFixedObligation(id: number, userId: string): Promise<boolean> {
    const result = await this.db
      .delete(fixedObligations)
      .where(and(eq(fixedObligations.id, id), eq(fixedObligations.userId, userId)))
      .returning();
    return result.length > 0;
  }

  public async getDebtSnowballPlan(
    userId: string,
    strategy: "snowball" | "avalanche" = "snowball"
  ): Promise<DebtSnowballPlan | null> {
    const telemetry = await this.getFinancialTelemetry(userId);
    if (!telemetry) return null;

    const obligations = await this.getFixedObligations(userId);
    const debts: DebtSnowballItem[] = obligations
      .filter((o) => o.category === "debt")
      .map((d) => ({
        id: d.id,
        name: d.name,
        monthlyAmount: d.amount,
        totalBalance: d.totalBalance ?? null,
        dueDayOfMonth: d.dueDayOfMonth,
      }));

    if (debts.length === 0) return null;

    return FinanceEngine.calculateDebtSnowballPlan({
      debts,
      freeDisposableIncomeCents: telemetry.freeDisposableIncome,
      strategy,
    });
  }

  /**
   * Timezone-aware date string (YYYY-MM-DD).
   */
  public getTodayDateString(date: Date = new Date(), timezone = "Europe/Kyiv"): string {
    try {
      const formatter = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      return formatter.format(date);
    } catch {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, "0");
      const d = String(date.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
  }

  /**
   * Start of the current budget period: the last recognized salary when there is one,
   * otherwise the payday from the profile schedule.
   */
  public async getBudgetPeriodStart(userId: string, currentDate: Date = new Date()): Promise<Date | null> {
    const profile = await this.getProfile(userId);
    if (!profile) return null;
    const paydayInfo = FinanceEngine.calculateDaysUntilPayday(currentDate, profile.paydayDayOfMonth, {
      scheduleType: profile.paydayScheduleType as PaydayScheduleType,
      anchorDateStr: profile.paydayAnchorDate,
      secondDayOfMonth: profile.paydaySecondDay,
    });
    const salaries = (await this.bank.getSalaryRecords(userId, currentDate)).filter(
      (s) => s.date.getTime() <= currentDate.getTime()
    );
    const lastSalary = salaries.length > 0 ? salaries[salaries.length - 1].date : null;
    if (lastSalary && currentDate.getTime() - lastSalary.getTime() < 40 * 24 * 60 * 60 * 1000) {
      return FinanceEngine.normalizeToMidnight(lastSalary);
    }
    return paydayInfo.currentPeriodStartDate;
  }

  /**
   * Computes full deterministic financial telemetry for a user at a given date.
   * With linked cards the limit follows the real balance ("balance" mode);
   * without them it is planned from the monthly income ("income" mode).
   */
  public async getFinancialTelemetry(
    userId: string,
    currentDate: Date = new Date()
  ): Promise<FinancialTelemetry | null> {
    const profile = await this.getProfile(userId);
    if (!profile) return null;
    const lang = (profile.language as SupportedLanguage) || "en";

    // Variable bills (utilities) count with the amount learned from their payments
    const obligations = await this.bank.getObligationsWithPayments(userId, currentDate);
    const totalFixedObligations = obligations.reduce((sum, o) => sum + o.expectedAmount, 0);
    const totalDebtMinimums = obligations.filter((o) => o.category === "debt").reduce((sum, o) => sum + o.amount, 0);

    const scheduleOptions = {
      scheduleType: profile.paydayScheduleType as PaydayScheduleType,
      anchorDateStr: profile.paydayAnchorDate,
      secondDayOfMonth: profile.paydaySecondDay,
    };
    const paydayInfo = FinanceEngine.calculateDaysUntilPayday(currentDate, profile.paydayDayOfMonth, scheduleOptions);

    const tz = profile.timezone || "Europe/Kyiv";
    const dayStart = startOfLocalDay(currentDate, tz);
    const weekStart = startOfLocalWeek(currentDate, tz);
    const upperBound = new Date(Math.max(Date.now(), currentDate.getTime()));
    const { available, hasBalances } = await this.bank.getAvailableOnCards(userId);
    const periodStart = hasBalances
      ? (await this.getBudgetPeriodStart(userId, currentDate))!
      : paydayInfo.currentPeriodStartDate;

    const since = new Date(
      Math.min(periodStart.getTime(), weekStart.getTime(), dayStart.getTime(), currentDate.getTime() - 40 * 86400000)
    );
    const recentTransactions = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          gte(transactions.createdAt, since),
          lte(transactions.createdAt, upperBound)
        )
      );
    const at = (t: Transaction, from: Date) => t.createdAt.getTime() >= from.getTime();
    const todayTxs = recentTransactions.filter((t) => at(t, dayStart));
    const todaySpent = sumSpending(todayTxs);
    const totalSpentInPeriod = sumSpending(recentTransactions.filter((t) => at(t, periodStart)));
    const weeklySpent = sumSpending(recentTransactions.filter((t) => at(t, weekStart)));

    const spentTodayByMember: Record<string, number> = {};
    for (const tx of todayTxs) {
      const amount = discretionaryAmount(tx);
      if (amount === 0) continue;
      const key = tx.memberId || "";
      spentTodayByMember[key] = (spentTodayByMember[key] || 0) + amount;
    }

    const savingsMode = (profile.savingsMode as SavingsMode) || "normal";
    let monthlyIncome = profile.monthlyIncome;
    let extraIncomesInPeriod = 0;
    let freeDisposable: number;
    let remainingFreeDisposable: number;
    let shortfall: number;
    let dailySafeToSpend: number;
    let savingsBufferCents: number;
    let daysUntilPayday = paydayInfo.daysRemaining;
    let nextPayday = paydayInfo.nextPaydayDate;
    let bank: BankBudgetDetails | undefined;

    if (hasBalances) {
      // ===== BALANCE MODE: real money on the cards =====
      const streams = deriveIncomeStreams(await this.bank.getSalaryRecords(userId, currentDate));
      let fallbackDate = paydayInfo.nextPaydayDate;
      if (streams.length === 0) {
        // A large income shortly before payday means the salary came early: plan until the next one
        const bigIncomeThreshold = Math.max(500000, Math.round(profile.monthlyIncome * 0.4));
        const earlySalary = recentTransactions.some(
          (t) =>
            t.kind === "income" &&
            isCounted(t) &&
            t.source === "monobank" &&
            t.direction === "in" &&
            t.amount >= bigIncomeThreshold &&
            t.createdAt.getTime() >= fallbackDate.getTime() - 7 * 86400000
        );
        if (earlySalary) {
          fallbackDate = FinanceEngine.calculateDaysUntilPayday(
            fallbackDate,
            profile.paydayDayOfMonth,
            scheduleOptions
          ).nextPaydayDate;
        }
      }

      const monthStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
      const savedThisMonth = recentTransactions
        .filter((t) => t.kind === "savings" && at(t, monthStart) && t.status === "approved_spent")
        .reduce((sum, t) => sum + (t.direction === "out" ? t.amount : -t.amount), 0);
      const savingsReserve = Math.max(0, profile.mandatorySavings - savedThisMonth);

      const cashflowObligations = obligations
        .filter((o) => o.source !== "credit_limit")
        .map((o) => ({
          id: o.id,
          name: o.name,
          amount: o.expectedAmount,
          dueDayOfMonth: o.dueDayOfMonth,
          paidPeriods: o.paidPeriods,
          paidAmounts: o.paidAmounts,
          variable: o.isVariable,
        }));

      // Only card spending is already reflected in the balance; add it back for a stable daily limit
      const spentTodayOnCards = sumSpending(todayTxs.filter((t) => t.source === "monobank"));

      const budget = computeBalanceBudget({
        today: currentDate,
        availableNow: available,
        spentToday: spentTodayOnCards,
        incomeStreams: streams,
        fallbackPayday: {
          date: fallbackDate,
          label: t(lang, "payday_label"),
          amount: profile.monthlyIncome,
        },
        obligations: cashflowObligations,
        savingsReserve,
        savingsMode,
        customDailyLimit: profile.customDailyLimit,
      });

      if (streams.length > 0) {
        monthlyIncome = streams.reduce((sum, s) => sum + s.expectedAmount, 0);
      }
      extraIncomesInPeriod = recentTransactions
        .filter((t) => t.kind === "income" && !t.isSalary && at(t, periodStart) && t.status === "approved_spent")
        .reduce((sum, t) => sum + t.amount, 0);

      freeDisposable = budget.freeUntilBinding;
      remainingFreeDisposable = Math.max(0, budget.freeUntilBinding - todaySpent);
      shortfall = Math.max(0, todaySpent - budget.freeUntilBinding);
      dailySafeToSpend = budget.dailyLimit;
      savingsBufferCents = budget.savingsBufferCents;
      daysUntilPayday = budget.daysRemaining;
      nextPayday = budget.bindingDate;
      const syncTimes = (await this.getMonobankAccounts(userId))
        .filter((a) => a.isTracked && !a.isJar)
        .map((a) => a.lastSyncTime);
      const dataUpdatedAt =
        syncTimes.length > 0 && syncTimes.every((x) => x)
          ? new Date(Math.min(...(syncTimes as number[])) * 1000)
          : null;
      bank = {
        dataUpdatedAt,
        availableOnCards: available,
        reservedObligations: budget.reservedObligations,
        savingsReserve,
        bindingLabel: budget.bindingLabel,
        salaryRecognized: streams.length > 0,
        unallocatedCash: await this.bank.getUnallocatedCash(userId, currentDate, true),
        upcomingIncomes: budget.incomes.map((e) => ({ label: e.label, amount: e.amount, date: e.date })),
        upcomingObligations: budget.obligations.map((e) => ({
          id: e.obligationId,
          label: e.label,
          amount: e.amount,
          date: e.date,
          overdue: e.overdue,
        })),
      };
    } else {
      // ===== INCOME MODE: planned from the monthly income =====
      const extraIncomesRows = await this.db
        .select()
        .from(extraIncomes)
        .where(
          and(
            eq(extraIncomes.userId, userId),
            gte(extraIncomes.createdAt, paydayInfo.currentPeriodStartDate),
            lte(extraIncomes.createdAt, upperBound)
          )
        );
      // Typed in by the bot's /income wizard, or as an income operation in the desktop app
      const typedIncome = recentTransactions
        .filter(
          (t) => t.kind === "income" && t.source !== "monobank" && at(t, periodStart) && t.status === "approved_spent"
        )
        .reduce((acc, t) => acc + t.amount, 0);
      extraIncomesInPeriod = extraIncomesRows.reduce((acc, e) => acc + e.amount, 0) + typedIncome;

      freeDisposable = FinanceEngine.calculateFreeDisposable(
        profile.monthlyIncome,
        totalFixedObligations,
        profile.mandatorySavings,
        extraIncomesInPeriod
      );
      remainingFreeDisposable = Math.max(0, freeDisposable - totalSpentInPeriod);
      shortfall = Math.max(0, totalSpentInPeriod - freeDisposable);

      // The daily limit is fixed at the start of the day: today's purchases do not shrink it
      const spentBeforeToday = totalSpentInPeriod - sumSpending(todayTxs.filter((t) => at(t, periodStart)));
      const budget = FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal: freeDisposable,
        remainingFreeDisposable: Math.max(0, freeDisposable - spentBeforeToday),
        daysRemaining: paydayInfo.daysRemaining,
        savingsMode,
        customDailyLimitCents: profile.customDailyLimit,
      });
      dailySafeToSpend = budget.dailyLimit;
      savingsBufferCents = budget.savingsBufferCents;
    }

    const { weeklyLimit, weeklyRemaining } = FinanceEngine.calculateWeeklyMetrics(dailySafeToSpend, weeklySpent);
    const remainingToday = Math.max(0, dailySafeToSpend - todaySpent);

    // Keep the per-day record (used by streaks) in sync with the computed numbers
    await this.syncDailyBudget(userId, this.getTodayDateString(currentDate, tz), dailySafeToSpend, todaySpent);

    const savedRecords = await this.db
      .select({ total: sum(savedCapital.amount) })
      .from(savedCapital)
      .where(eq(savedCapital.userId, userId));
    const totalSavedCapital = savedRecords[0]?.total ? Number(savedRecords[0].total) : 0;

    return {
      currency: profile.currency,
      timezone: profile.timezone,
      language: lang,
      monthlyIncome,
      extraIncomesInPeriod,
      mandatorySavings: profile.mandatorySavings,
      savingsMode,
      savingsBufferCents,
      customDailyLimit: profile.customDailyLimit,
      weeklyLimit,
      weeklySpent,
      weeklyRemaining,
      totalFixedObligations,
      freeDisposableIncome: freeDisposable,
      totalSpentInPeriod,
      remainingFreeDisposable,
      shortfall,
      daysUntilPayday,
      nextPayday,
      dailySafeToSpend,
      todaySpent,
      remainingToday,
      totalSavedCapital,
      totalDebtMinimums,
      streakCount: profile.streakCount,
      paydayScheduleType: (profile.paydayScheduleType as PaydayScheduleType) || "monthly",
      isFloatingPayday: paydayInfo.isFloatingPayday,
      budgetMode: hasBalances ? "balance" : "income",
      bank,
      spentTodayByMember,
    };
  }

  private async syncDailyBudget(userId: string, dateStr: string, allowance: number, spent: number): Promise<void> {
    const budget = await this.getOrCreateDailyBudget(userId, dateStr, allowance);
    const isOverdrawn = spent > allowance;
    if (budget.baseAllowance !== allowance || budget.spentAmount !== spent || budget.isOverdrawn !== isOverdrawn) {
      await this.db
        .update(dailyBudgets)
        .set({ baseAllowance: allowance, spentAmount: spent, isOverdrawn })
        .where(eq(dailyBudgets.id, budget.id));
    }
  }

  public async getOrCreateDailyBudget(userId: string, dateStr: string, currentDsts: number): Promise<DailyBudget> {
    const existing = await this.db
      .select()
      .from(dailyBudgets)
      .where(and(eq(dailyBudgets.userId, userId), eq(dailyBudgets.date, dateStr)))
      .limit(1);

    if (existing.length > 0) {
      return existing[0];
    }

    const [created] = await this.db
      .insert(dailyBudgets)
      .values({
        userId,
        date: dateStr,
        baseAllowance: currentDsts,
        spentAmount: 0,
        isOverdrawn: false,
      })
      .returning();

    return created;
  }

  public async evaluateUserExpense(
    userId: string,
    purchaseAmountCents: number,
    currentDate: Date = new Date()
  ): Promise<{ telemetry: FinancialTelemetry; evaluation: PurchaseEvaluation } | null> {
    const telemetry = await this.getFinancialTelemetry(userId, currentDate);
    if (!telemetry) return null;

    const evaluation = FinanceEngine.evaluatePurchase({
      purchaseAmount: purchaseAmountCents,
      todayAllowance: telemetry.dailySafeToSpend,
      todaySpent: telemetry.todaySpent,
      remainingFreeDisposable: telemetry.remainingFreeDisposable,
      daysRemaining: telemetry.daysUntilPayday,
      minimumDebtPayment: telemetry.totalDebtMinimums,
    });

    return { telemetry, evaluation };
  }

  public async createPendingTransaction(params: {
    userId: string;
    amountCents: number;
    itemName: string;
    category?: string;
    /** Household member who typed it. */
    memberId?: string;
  }): Promise<Transaction> {
    const [tx] = await this.db
      .insert(transactions)
      .values({
        userId: params.userId,
        memberId: params.memberId ?? params.userId,
        amount: params.amountCents,
        itemName: params.itemName,
        category: params.category || "general",
        status: "pending_approval",
        isImpulseOverride: false,
        createdAt: new Date(),
      })
      .returning();
    return tx;
  }

  /** Money received outside the linked cards (cash, a side job), typed in by hand. */
  public async recordTypedIncome(params: {
    userId: string;
    amountCents: number;
    title: string;
    memberId?: string;
  }): Promise<Transaction> {
    const [tx] = await this.db
      .insert(transactions)
      .values({
        userId: params.userId,
        memberId: params.memberId ?? params.userId,
        amount: params.amountCents,
        itemName: params.title,
        category: "income",
        kind: "income",
        direction: "in",
        status: "approved_spent",
        createdAt: new Date(),
      })
      .returning();
    return tx;
  }

  /** Typed purchases still waiting for a decision (put off by the impulse check), oldest first. */
  public async getPendingPurchases(userId: string, since: Date): Promise<Transaction[]> {
    return this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.status, "pending_approval"),
          ne(transactions.source, "monobank"),
          gte(transactions.createdAt, since)
        )
      )
      .orderBy(asc(transactions.createdAt));
  }

  public async getTransaction(id: number): Promise<Transaction | null> {
    const rows = await this.db.select().from(transactions).where(eq(transactions.id, id)).limit(1);
    return rows[0] || null;
  }

  /** Last purchase typed in the chat (card operations are corrected with their own buttons). */
  public async getLastActiveTransaction(userId: string): Promise<Transaction | null> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.status, "approved_spent"),
          ne(transactions.source, "monobank")
        )
      )
      .orderBy(desc(transactions.createdAt))
      .limit(1);
    return rows[0] || null;
  }

  /**
   * A typed purchase is usually paid with cash that was already counted at the ATM:
   * that part is marked as covered so it is not spent twice. With linked cards, cash typed in as
   * received covers purchases too: it is money the card balance never had.
   */
  private async cashCoverage(tx: Transaction): Promise<number> {
    if (tx.source === "monobank" || tx.kind !== "expense") return 0;
    const { hasBalances } = await this.bank.getAvailableOnCards(tx.userId);
    return Math.min(tx.amount, await this.bank.getUnallocatedCash(tx.userId, new Date(), hasBalances));
  }

  /** A card payment with this amount in the last two hours (a typed purchase may repeat it). */
  public async findRecentCardPayment(userId: string, amountCents: number): Promise<Transaction | null> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.source, "monobank"),
          eq(transactions.kind, "expense"),
          eq(transactions.amount, amountCents),
          gte(transactions.createdAt, new Date(Date.now() - 2 * 60 * 60 * 1000))
        )
      )
      .orderBy(desc(transactions.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }

  /** Drops a typed purchase that turned out to be a duplicate (not counted as "saved"). */
  public async discardPendingTransaction(transactionId: number, userId: string): Promise<boolean> {
    const rows = await this.db
      .update(transactions)
      .set({ status: "cancelled_mistake" })
      .where(
        and(
          eq(transactions.id, transactionId),
          eq(transactions.userId, userId),
          eq(transactions.status, "pending_approval")
        )
      )
      .returning();
    return rows.length > 0;
  }

  public async approveTransaction(transactionId: number): Promise<Transaction | null> {
    const tx = await this.getTransaction(transactionId);
    if (!tx || tx.status !== "pending_approval") return null;

    const [updatedTx] = await this.db
      .update(transactions)
      .set({ status: "approved_spent", cashCovered: await this.cashCoverage(tx) })
      .where(eq(transactions.id, transactionId))
      .returning();

    return updatedTx;
  }

  public async cancelTransactionAndSave(transactionId: number): Promise<Transaction | null> {
    const tx = await this.getTransaction(transactionId);
    if (!tx || tx.status !== "pending_approval") return null;

    const [updatedTx] = await this.db
      .update(transactions)
      .set({ status: "cancelled_saved" })
      .where(eq(transactions.id, transactionId))
      .returning();

    await this.db.insert(savedCapital).values({
      transactionId: tx.id,
      userId: tx.userId,
      amount: tx.amount,
      createdAt: new Date(),
    });

    await this.db
      .update(impulseCooldowns)
      .set({ status: "cancelled" })
      .where(and(eq(impulseCooldowns.transactionId, transactionId), eq(impulseCooldowns.status, "pending")));

    return updatedTx;
  }

  public async overrideImpulseTransaction(transactionId: number): Promise<Transaction | null> {
    const tx = await this.getTransaction(transactionId);
    if (!tx || (tx.status !== "pending_approval" && tx.status !== "forced_override")) {
      return null;
    }

    const [updatedTx] = await this.db
      .update(transactions)
      .set({
        status: "forced_override",
        isImpulseOverride: true,
        cashCovered: tx.status === "pending_approval" ? await this.cashCoverage(tx) : tx.cashCovered,
      })
      .where(eq(transactions.id, transactionId))
      .returning();

    // Reset streak on forced override
    await this.db.update(financialProfile).set({ streakCount: 0 }).where(eq(financialProfile.userId, tx.userId));

    await this.db
      .update(impulseCooldowns)
      .set({ status: "completed" })
      .where(and(eq(impulseCooldowns.transactionId, transactionId), eq(impulseCooldowns.status, "pending")));

    return updatedTx;
  }

  /**
   * UNDO TRANSACTION: Reverts an approved or override purchase.
   */
  public async undoTransaction(transactionId: number, userId: string): Promise<Transaction | null> {
    const tx = await this.getTransaction(transactionId);
    if (!tx || tx.userId !== userId) return null;
    if (tx.status !== "approved_spent" && tx.status !== "forced_override") return null;

    const [revertedTx] = await this.db
      .update(transactions)
      .set({ status: "cancelled_mistake", obligationId: null })
      .where(eq(transactions.id, transactionId))
      .returning();
    await this.db.delete(obligationPayments).where(eq(obligationPayments.transactionId, transactionId));

    return revertedTx;
  }

  public async getRecentTransactions(userId: string, limit = 10): Promise<Transaction[]> {
    return this.db
      .select()
      .from(transactions)
      .where(eq(transactions.userId, userId))
      .orderBy(desc(transactions.createdAt))
      .limit(limit);
  }

  /** Category of a purchase typed by hand (bank operations use bank.setCategory, which also learns). */
  public async updateTransactionCategory(id: number, userId: string, category: string): Promise<boolean> {
    const rows = await this.db
      .update(transactions)
      .set({ category })
      .where(and(eq(transactions.id, id), eq(transactions.userId, userId)))
      .returning();
    return rows.length > 0;
  }

  /** A page of the operations feed, newest first. */
  public async listTransactions(
    userId: string,
    options: {
      offset?: number;
      limit?: number;
      memberId?: string | null;
      filter?: "all" | "spending" | "income" | "other";
      query?: string | null;
      category?: string | null;
      /** Leave out deleted purchases and declined impulses (the desktop feed shows only real operations). */
      hideCancelled?: boolean;
    } = {}
  ): Promise<Transaction[]> {
    const conditions = [eq(transactions.userId, userId), ne(transactions.status, "pending_approval")];
    if (options.hideCancelled) {
      conditions.push(notInArray(transactions.status, ["cancelled_saved", "cancelled_mistake"]));
    }
    if (options.memberId) {
      // Operations from before the household had members carry no member and are the owner's.
      const byMember = eq(transactions.memberId, options.memberId);
      conditions.push(options.memberId === userId ? or(byMember, isNull(transactions.memberId))! : byMember);
    }
    if (options.category) conditions.push(eq(transactions.category, options.category));
    if (options.filter === "spending") {
      conditions.push(inArray(transactions.kind, ["expense", "refund", "cash_withdrawal"]));
    } else if (options.filter === "income") {
      conditions.push(eq(transactions.kind, "income"));
    } else if (options.filter === "other") {
      conditions.push(inArray(transactions.kind, ["transfer", "savings"]));
    }
    const rows = await this.db
      .select()
      .from(transactions)
      .where(and(...conditions))
      .orderBy(desc(transactions.createdAt), desc(transactions.id));
    const query = options.query?.trim().toLowerCase();
    const filtered = query ? rows.filter((r) => r.itemName.toLowerCase().includes(query)) : rows;
    const offset = Math.max(0, options.offset ?? 0);
    return filtered.slice(offset, offset + Math.min(100, Math.max(1, options.limit ?? 30)));
  }

  public async getTransactionsBetween(userId: string, from: Date, to: Date): Promise<Transaction[]> {
    return this.db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), gte(transactions.createdAt, from), lte(transactions.createdAt, to)));
  }

  // ==========================================
  // WHO SYNCS THE BANK
  // ==========================================

  /**
   * Takes or renews the bank sync for `holder`. A preferred holder (the bot, which also sends the
   * Telegram messages) always takes it; another one only when it is free or has gone quiet for
   * `ttlMs`. Returns whether `holder` may sync now.
   */
  public async claimSyncLease(
    holder: string,
    options: { preferred: boolean; ttlMs: number; now?: Date }
  ): Promise<boolean> {
    const now = options.now ?? new Date();
    const [current] = await this.db.select().from(syncLease).where(eq(syncLease.id, 1)).limit(1);
    const age = current ? now.getTime() - current.renewedAt.getTime() : Infinity;
    if (current?.holder === holder && age >= 0 && age < options.ttlMs / 3) return true; // fresh enough, no write
    if (current && current.holder !== holder && age < options.ttlMs && !options.preferred) return false;
    await this.db
      .insert(syncLease)
      .values({ id: 1, holder, renewedAt: now })
      .onConflictDoUpdate({ target: syncLease.id, set: { holder, renewedAt: now } });
    return true;
  }

  /** Who synced the bank last and when; null before anyone did. */
  public async getSyncLease(): Promise<{ holder: string; renewedAt: Date } | null> {
    const [current] = await this.db.select().from(syncLease).where(eq(syncLease.id, 1)).limit(1);
    return current ? { holder: current.holder, renewedAt: current.renewedAt } : null;
  }

  // ==========================================
  // CATEGORY LIMITS
  // ==========================================

  /** Limits per category for one period between paydays, in cents. */
  public async getCategoryLimits(userId: string): Promise<Map<string, number>> {
    const rows = await this.db.select().from(categoryLimits).where(eq(categoryLimits.userId, userId));
    return new Map(rows.map((r) => [r.category, r.amount]));
  }

  /** Sets a category's limit; null or 0 removes it. */
  public async setCategoryLimit(userId: string, category: string, amountCents: number | null): Promise<void> {
    if (!amountCents || amountCents <= 0) {
      await this.db
        .delete(categoryLimits)
        .where(and(eq(categoryLimits.userId, userId), eq(categoryLimits.category, category)));
      return;
    }
    await this.db
      .insert(categoryLimits)
      .values({ userId, category, amount: amountCents, createdAt: new Date() })
      .onConflictDoUpdate({ target: [categoryLimits.userId, categoryLimits.category], set: { amount: amountCents } });
  }

  // ==========================================
  // FINANCIAL GOALS (TARGET PIGGY BANKS)
  // ==========================================
  public async createGoal(params: {
    userId: string;
    name: string;
    targetAmountCents: number;
    initialAmountCents?: number;
  }): Promise<FinancialGoal> {
    const [goal] = await this.db
      .insert(financialGoals)
      .values({
        userId: params.userId,
        name: params.name,
        targetAmount: params.targetAmountCents,
        currentAmount: params.initialAmountCents || 0,
        createdAt: new Date(),
      })
      .returning();
    return goal;
  }

  public async getGoals(userId: string): Promise<FinancialGoal[]> {
    return this.db
      .select()
      .from(financialGoals)
      .where(eq(financialGoals.userId, userId))
      .orderBy(desc(financialGoals.createdAt));
  }

  public async getGoal(goalId: number, userId: string): Promise<FinancialGoal | null> {
    const rows = await this.db
      .select()
      .from(financialGoals)
      .where(and(eq(financialGoals.id, goalId), eq(financialGoals.userId, userId)))
      .limit(1);
    return rows[0] || null;
  }

  public async depositToGoal(goalId: number, userId: string, amountCents: number): Promise<FinancialGoal | null> {
    const goal = await this.getGoal(goalId, userId);
    if (!goal) return null;

    const newAmount = goal.currentAmount + amountCents;
    const [updated] = await this.db
      .update(financialGoals)
      .set({ currentAmount: newAmount })
      .where(eq(financialGoals.id, goalId))
      .returning();

    return updated;
  }

  /** Goal progress follows a Monobank jar: whatever you put there counts towards the goal. */
  public async linkGoalToJar(
    goalId: number,
    userId: string,
    jarAccountRef: number | null
  ): Promise<FinancialGoal | null> {
    const goal = await this.getGoal(goalId, userId);
    if (!goal) return null;
    if (jarAccountRef !== null) {
      const jar = await this.getMonobankAccount(jarAccountRef, userId);
      if (!jar || !jar.isJar) return null;
    }
    await this.db.update(financialGoals).set({ jarAccountRef }).where(eq(financialGoals.id, goalId));
    await this.syncJarGoals(userId);
    return this.getGoal(goalId, userId);
  }

  public async syncJarGoals(userId: string): Promise<void> {
    const goals = (await this.getGoals(userId)).filter((g) => g.jarAccountRef);
    if (goals.length === 0) return;
    const accounts = await this.bank.getAccounts(userId);
    for (const goal of goals) {
      const jar = accounts.find((a) => a.id === goal.jarAccountRef);
      if (!jar || jar.balance === null) continue;
      const amount = currencyRates.toUah(jar.balance, jar.currencyCode);
      if (amount === null || amount === goal.currentAmount) continue;
      await this.db.update(financialGoals).set({ currentAmount: amount }).where(eq(financialGoals.id, goal.id));
    }
  }

  public async deleteGoal(goalId: number, userId: string): Promise<boolean> {
    const result = await this.db
      .delete(financialGoals)
      .where(and(eq(financialGoals.id, goalId), eq(financialGoals.userId, userId)))
      .returning();
    return result.length > 0;
  }

  // ==========================================
  // EXTRA INCOMES (BONUSES / CASHBACK / WINDFALLS)
  // ==========================================
  public async addExtraIncome(params: { userId: string; amountCents: number; source: string }): Promise<ExtraIncome> {
    const [record] = await this.db
      .insert(extraIncomes)
      .values({
        userId: params.userId,
        amount: params.amountCents,
        source: params.source || "Дополнительный доход",
        createdAt: new Date(),
      })
      .returning();
    return record;
  }

  public async getExtraIncomes(userId: string, limit = 5): Promise<ExtraIncome[]> {
    return this.db
      .select()
      .from(extraIncomes)
      .where(eq(extraIncomes.userId, userId))
      .orderBy(desc(extraIncomes.createdAt))
      .limit(limit);
  }

  // ==========================================
  // CATEGORY ANALYTICS & STATS
  // ==========================================
  public async getCategoryStatistics(
    userId: string,
    startDate?: Date,
    endDate: Date = new Date()
  ): Promise<{
    stats: CategoryStat[];
    totalSpent: number;
    savedCapitalCents: number;
    savedCount: number;
    /** Spending per household member (Telegram ID; "" for entries without one). */
    byMember: Record<string, number>;
  }> {
    const profile = await this.getProfile(userId);
    const start = startDate ?? (await this.getBudgetPeriodStart(userId, endDate)) ?? undefined;

    const txRows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          start ? gte(transactions.createdAt, start) : undefined,
          lte(transactions.createdAt, endDate)
        )
      );

    const savedTxs = txRows.filter((t) => t.status === "cancelled_saved");
    const savedCapitalCents = savedTxs.reduce((acc, t) => acc + t.amount, 0);
    const savedCount = savedTxs.length;

    const currency = profile?.currency || "UAH";
    const totals = spendingByCategory(txRows);
    const totalSpent = Array.from(totals.values()).reduce((a, b) => a + b, 0);

    const byMember: Record<string, number> = {};
    const counts = new Map<string, number>();
    const samples = new Map<string, string[]>();
    for (const tx of [...txRows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      if (!isCounted(tx)) continue;
      const amount = sumSpending([tx], false);
      if (amount !== 0) {
        const key = tx.memberId || "";
        byMember[key] = (byMember[key] || 0) + amount;
      }
      const cat = tx.kind === "cash_withdrawal" ? "cash" : tx.obligationId ? "bills" : tx.category || "general";
      if (tx.kind !== "expense" && tx.kind !== "cash_withdrawal") continue;
      counts.set(cat, (counts.get(cat) || 0) + 1);
      const formattedItem = `${tx.itemName} (${FinanceEngine.formatCents(tx.amount, currency)})`;
      const list = samples.get(cat) || [];
      if (!list.includes(formattedItem)) list.push(formattedItem);
      samples.set(cat, list);
    }

    const stats: CategoryStat[] = [];
    for (const [cat, amount] of totals.entries()) {
      stats.push({
        category: cat,
        amountCents: amount,
        percentage: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
        count: counts.get(cat) || 0,
        sampleItems: (samples.get(cat) || []).slice(-3), // up to 3 most recent unique items
      });
    }
    stats.sort((a, b) => b.amountCents - a.amountCents);

    return { stats, totalSpent, savedCapitalCents, savedCount, byMember };
  }

  // ==========================================
  // STREAK MANAGEMENT
  // ==========================================
  public async checkAndUpdateStreak(userId: string): Promise<number> {
    const profile = await this.getProfile(userId);
    if (!profile) return 0;

    const tz = profile.timezone || "Europe/Kyiv";
    const todayStr = this.getTodayDateString(new Date(), tz);

    if (profile.lastStreakDate === todayStr) {
      return profile.streakCount;
    }

    // Recomputes today's record (allowance and spending) before it is judged
    await this.getFinancialTelemetry(userId);

    // Check today's budget
    const todayBudget = await this.db
      .select()
      .from(dailyBudgets)
      .where(and(eq(dailyBudgets.userId, userId), eq(dailyBudgets.date, todayStr)))
      .limit(1);

    const budget = todayBudget[0];
    if (budget && budget.isOverdrawn) {
      await this.db
        .update(financialProfile)
        .set({ streakCount: 0, lastStreakDate: todayStr })
        .where(eq(financialProfile.userId, userId));
      return 0;
    }

    const newStreak = profile.streakCount + 1;
    await this.db
      .update(financialProfile)
      .set({ streakCount: newStreak, lastStreakDate: todayStr })
      .where(eq(financialProfile.userId, userId));

    return newStreak;
  }

  public async isUserAuthorized(userId: string): Promise<boolean> {
    const rows = await this.db.select().from(authorizedUsers).where(eq(authorizedUsers.userId, userId)).limit(1);
    return rows.length > 0;
  }

  public async authorizeUser(userId: string): Promise<void> {
    await this.db
      .insert(authorizedUsers)
      .values({
        userId,
        authorizedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  // ==========================================
  // MONOBANK MULTI-CARD INTEGRATION
  // ==========================================
  // Tokens are encrypted in the database and decrypted only when read through this service.

  private decryptAccount(account: MonobankAccount): MonobankAccount {
    const token = decryptSecret(account.token);
    if (token === null) {
      console.warn(
        `[Security] Cannot decrypt Monobank token for account ${account.id}. ` +
          `The encryption key has changed — the card must be re-linked.`
      );
      return { ...account, token: "" };
    }
    return { ...account, token };
  }

  /**
   * Encrypts tokens saved by older versions in plain text. Returns the number of migrated rows.
   */
  public async encryptLegacyMonobankTokens(): Promise<number> {
    const rows = await this.db.select().from(monobankAccounts);
    let migrated = 0;
    for (const row of rows) {
      if (!isEncryptedSecret(row.token)) {
        await this.db
          .update(monobankAccounts)
          .set({ token: encryptSecret(row.token) })
          .where(eq(monobankAccounts.id, row.id));
        migrated++;
      }
    }
    return migrated;
  }

  public async addMonobankAccount(params: {
    userId: string;
    token: string;
    accountName: string;
    accountId: string;
    maskedPan?: string;
    currencyCode?: number;
    lastSyncTime?: number;
    memberId?: string;
    iban?: string;
    balance?: number;
    creditLimit?: number;
    isJar?: boolean;
  }): Promise<MonobankAccount> {
    const [created] = await this.db
      .insert(monobankAccounts)
      .values({
        userId: params.userId,
        memberId: params.memberId ?? params.userId,
        iban: params.iban ?? null,
        balance: params.balance ?? null,
        creditLimit: params.creditLimit ?? 0,
        balanceUpdatedAt: params.balance !== undefined ? Math.floor(Date.now() / 1000) : null,
        isJar: params.isJar ?? false,
        token: encryptSecret(params.token.trim()),
        accountName: params.accountName.trim(),
        accountId: params.accountId,
        maskedPan: params.maskedPan ?? null,
        currencyCode: params.currencyCode ?? 980,
        lastSyncTime: params.lastSyncTime ?? Math.floor(Date.now() / 1000),
        createdAt: new Date(),
      })
      .returning();
    return this.decryptAccount(created);
  }

  public async getMonobankAccounts(userId: string): Promise<MonobankAccount[]> {
    const rows = await this.db.select().from(monobankAccounts).where(eq(monobankAccounts.userId, userId));
    return rows.map((row) => this.decryptAccount(row));
  }

  public async getAllMonobankAccounts(): Promise<MonobankAccount[]> {
    const rows = await this.db.select().from(monobankAccounts);
    return rows.map((row) => this.decryptAccount(row));
  }

  public async getMonobankAccount(id: number, userId?: string): Promise<MonobankAccount | null> {
    const condition = userId
      ? and(eq(monobankAccounts.id, id), eq(monobankAccounts.userId, userId))
      : eq(monobankAccounts.id, id);

    const rows = await this.db.select().from(monobankAccounts).where(condition).limit(1);

    return rows[0] ? this.decryptAccount(rows[0]) : null;
  }

  public async removeMonobankAccount(id: number, userId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(monobankAccounts)
      .where(and(eq(monobankAccounts.id, id), eq(monobankAccounts.userId, userId)))
      .returning();
    return deleted.length > 0;
  }

  public async updateMonobankAccountSync(id: number, lastSyncTime: number): Promise<void> {
    await this.db.update(monobankAccounts).set({ lastSyncTime }).where(eq(monobankAccounts.id, id));
  }

  /**
   * Records a card expense directly (deduplicated by externalId).
   * The sync scheduler uses bank.recordOperation(); this is kept for simple imports and tests.
   */
  public async recordMonobankExpense(params: {
    userId: string;
    amountCents: number;
    itemName: string;
    category: string;
    externalId: string;
    cardLabel: string;
    transactionDate?: Date;
    memberId?: string;
  }): Promise<{ transaction: Transaction; dsts: number; remainingToday: number } | null> {
    const existing = await this.db
      .select()
      .from(transactions)
      .where(eq(transactions.externalId, params.externalId))
      .limit(1);
    if (existing.length > 0) {
      return null;
    }

    const [tx] = await this.db
      .insert(transactions)
      .values({
        userId: params.userId,
        memberId: params.memberId ?? null,
        amount: params.amountCents,
        itemName: params.itemName,
        category: params.category || "general",
        status: "approved_spent",
        isImpulseOverride: false,
        externalId: params.externalId,
        source: "monobank",
        cardLabel: params.cardLabel,
        kind: "expense",
        direction: "out",
        createdAt: params.transactionDate || new Date(),
      })
      .returning();

    const telemetry = await this.getFinancialTelemetry(params.userId);
    return {
      transaction: tx,
      dsts: telemetry?.dailySafeToSpend ?? 0,
      remainingToday: telemetry?.remainingToday ?? 0,
    };
  }

  /**
   * Finds credit limits in use, installments and loan payments in the linked cards.
   * Works from the stored balances and the last 35 days of imported operations,
   * so it never competes with the sync for Monobank's one-request-per-minute limit.
   */
  public async scanUserMonobankCredits(userId: string): Promise<DetectedCreditItem[]> {
    const accounts = (await this.getMonobankAccounts(userId)).filter((a) => !a.isJar);
    if (accounts.length === 0) {
      return [];
    }

    const existingObligations = await this.getFixedObligations(userId);
    const existingDebts = existingObligations.filter((o) => o.category === "debt");
    const profile = await this.getProfile(userId);
    const lang = (profile?.language as SupportedLanguage) || "en";

    const since = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000);
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.userId, userId), eq(transactions.source, "monobank"), gte(transactions.createdAt, since))
      );

    const statementItems: (MonobankStatementItem & { cardLabel?: string })[] = rows.map((r) => ({
      id: r.externalId || String(r.id),
      time: Math.floor(r.createdAt.getTime() / 1000),
      description: r.itemName,
      mcc: r.mcc ?? 0,
      originalMcc: r.mcc ?? 0,
      amount: r.direction === "out" ? -r.amount : r.amount,
      operationAmount: r.direction === "out" ? -r.amount : r.amount,
      currencyCode: 980,
      commissionRate: 0,
      cashbackAmount: 0,
      balance: 0,
      hold: r.isHold,
      cardLabel: r.cardLabel ?? undefined,
    }));

    return MonobankService.detectCreditsAndInstallments({
      accounts: accounts
        .filter((a) => a.currencyCode === 980 && a.balance !== null)
        .map((a) => ({
          id: a.accountId,
          name: a.accountName,
          creditLimit: a.creditLimit || 0,
          balance: a.balance ?? 0,
          maskedPan: a.maskedPan ? [a.maskedPan] : null,
        })),
      statementItems,
      existingDebts,
      lang,
    });
  }

  /**
   * Imports a detected credit/installment item into user's fixed obligations.
   */
  public async importMonobankCredit(
    userId: string,
    item: DetectedCreditItem,
    customDueDay?: number
  ): Promise<FixedObligation> {
    const dueDayOfMonth = customDueDay ?? item.suggestedDueDay ?? item.dueDayOfMonth ?? 1;
    return this.addFixedObligation({
      userId,
      name: item.name,
      amountCents: item.monthlyAmountCents,
      category: "debt",
      dueDayOfMonth,
      totalBalanceCents: item.totalBalanceCents ?? null,
      source: item.sourceType,
      // Next month's card payment with the same text is recognized as this installment
      matchPattern: item.sourceType === "credit_limit" ? null : normalizeMerchant(item.rawDescription),
    });
  }

  /**
   * Batch imports all unimported detected credit/installment items.
   */
  public async importAllMonobankCredits(userId: string, items: DetectedCreditItem[]): Promise<FixedObligation[]> {
    const imported: FixedObligation[] = [];
    for (const item of items) {
      if (!item.isAlreadyImported) {
        const ob = await this.importMonobankCredit(userId, item);
        imported.push(ob);
      }
    }
    return imported;
  }
}
