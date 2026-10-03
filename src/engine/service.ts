import { eq, and, gte, lte, desc, sum } from "drizzle-orm";
import { DatabaseInstance } from "../db/index.js";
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
  FinancialProfile,
  FixedObligation,
  DailyBudget,
  Transaction,
  FinancialGoal,
  ExtraIncome,
  MonobankAccount,
  NewMonobankAccount,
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
} from "./types.js";
import { SupportedLanguage, t } from "../i18n/translations.js";
import {
  MonobankService,
  DetectedCreditItem,
  MonobankStatementItem,
} from "../services/monobank.js";
import { decryptSecret, encryptSecret, isEncryptedSecret } from "../security/secrets.js";

export class FinanceService {
  constructor(private db: DatabaseInstance) {}

  public async getProfile(userId: string): Promise<FinancialProfile | null> {
    const rows = await this.db
      .select()
      .from(financialProfile)
      .where(eq(financialProfile.userId, userId))
      .limit(1);
    return rows[0] || null;
  }

  public async getAllProfilesWithDigests(): Promise<FinancialProfile[]> {
    return this.db
      .select()
      .from(financialProfile)
      .where(eq(financialProfile.digestEnabled, true));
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

  public async setLanguage(
    userId: string,
    language: SupportedLanguage
  ): Promise<FinancialProfile | null> {
    return this.updateProfileSettings(userId, { language });
  }

  public async addFixedObligation(params: {
    userId: string;
    name: string;
    amountCents: number;
    category: "debt" | "housing" | "utilities" | "sub";
    dueDayOfMonth?: number;
    totalBalanceCents?: number | null;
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
      })
      .returning();
    return created;
  }

  public async updateFixedObligationBalance(
    id: number,
    userId: string,
    totalBalanceCents: number
  ): Promise<boolean> {
    const result = await this.db
      .update(fixedObligations)
      .set({ totalBalance: totalBalanceCents })
      .where(and(eq(fixedObligations.id, id), eq(fixedObligations.userId, userId)))
      .returning();
    return result.length > 0;
  }

  public async updateFixedObligationDueDay(
    id: number,
    userId: string,
    dueDayOfMonth: number
  ): Promise<boolean> {
    const result = await this.db
      .update(fixedObligations)
      .set({ dueDayOfMonth })
      .where(and(eq(fixedObligations.id, id), eq(fixedObligations.userId, userId)))
      .returning();
    return result.length > 0;
  }

  public async getFixedObligations(userId: string): Promise<FixedObligation[]> {
    return this.db
      .select()
      .from(fixedObligations)
      .where(eq(fixedObligations.userId, userId));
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
   * Computes full deterministic financial telemetry for a user at a given date.
   */
  public async getFinancialTelemetry(
    userId: string,
    currentDate: Date = new Date()
  ): Promise<FinancialTelemetry | null> {
    const profile = await this.getProfile(userId);
    if (!profile) return null;

    const obligations = await this.getFixedObligations(userId);
    const totalFixedObligations = obligations.reduce((sum, o) => sum + o.amount, 0);
    const totalDebtMinimums = obligations
      .filter((o) => o.category === "debt")
      .reduce((sum, o) => sum + o.amount, 0);

    const paydayInfo = FinanceEngine.calculateDaysUntilPayday(
      currentDate,
      profile.paydayDayOfMonth,
      {
        scheduleType: profile.paydayScheduleType as PaydayScheduleType,
        anchorDateStr: profile.paydayAnchorDate,
        secondDayOfMonth: profile.paydaySecondDay,
      }
    );

    // Query extra incomes in current pay cycle
    const extraIncomesRows = await this.db
      .select()
      .from(extraIncomes)
      .where(
        and(
          eq(extraIncomes.userId, userId),
          gte(extraIncomes.createdAt, paydayInfo.currentPeriodStartDate),
          lte(extraIncomes.createdAt, new Date())
        )
      );

    const extraIncomesInPeriod = extraIncomesRows.reduce((acc, e) => acc + e.amount, 0);

    const freeDisposable = FinanceEngine.calculateFreeDisposable(
      profile.monthlyIncome,
      totalFixedObligations,
      profile.mandatorySavings,
      extraIncomesInPeriod
    );

    // Sum all confirmed expenses in current pay cycle
    const periodTransactions = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          gte(transactions.createdAt, paydayInfo.currentPeriodStartDate),
          lte(transactions.createdAt, new Date())
        )
      );

    const totalSpentInPeriod = periodTransactions
      .filter((t) => t.status === "approved_spent" || t.status === "forced_override")
      .reduce((acc, t) => acc + t.amount, 0);

    const remainingFreeDisposable = Math.max(0, freeDisposable - totalSpentInPeriod);

    const savingsMode = (profile.savingsMode as SavingsMode) || "normal";
    const { dailyLimit: dailySafeToSpend, savingsBufferCents } =
      FinanceEngine.calculateDailyBudgetAndBuffer({
        freeDisposableTotal: freeDisposable,
        remainingFreeDisposable,
        daysRemaining: paydayInfo.daysRemaining,
        savingsMode,
        customDailyLimitCents: profile.customDailyLimit,
      });

    // Calculate current week spent (from Monday 00:00)
    const dayOfWeek = currentDate.getDay();
    const diffToMonday = (dayOfWeek + 6) % 7;
    const monday = new Date(currentDate);
    monday.setDate(currentDate.getDate() - diffToMonday);
    monday.setHours(0, 0, 0, 0);

    const weeklySpent = periodTransactions
      .filter(
        (t) =>
          (t.status === "approved_spent" || t.status === "forced_override") &&
          new Date(t.createdAt).getTime() >= monday.getTime()
      )
      .reduce((acc, t) => acc + t.amount, 0);

    const { weeklyLimit, weeklyRemaining } = FinanceEngine.calculateWeeklyMetrics(
      dailySafeToSpend,
      weeklySpent
    );

    // Retrieve or create today's daily budget record
    const todayStr = this.getTodayDateString(currentDate, profile.timezone);
    const todayBudget = await this.getOrCreateDailyBudget(userId, todayStr, dailySafeToSpend);

    const todaySpent = todayBudget.spentAmount;
    const remainingToday = Math.max(0, todayBudget.baseAllowance - todaySpent);

    // Total saved capital tally
    const savedRecords = await this.db
      .select({ total: sum(savedCapital.amount) })
      .from(savedCapital)
      .where(eq(savedCapital.userId, userId));

    const totalSavedCapital = savedRecords[0]?.total ? Number(savedRecords[0].total) : 0;

    return {
      currency: profile.currency,
      timezone: profile.timezone,
      language: (profile.language as SupportedLanguage) || "en",
      monthlyIncome: profile.monthlyIncome,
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
      daysUntilPayday: paydayInfo.daysRemaining,
      nextPayday: paydayInfo.nextPaydayDate,
      dailySafeToSpend,
      todaySpent,
      remainingToday,
      totalSavedCapital,
      totalDebtMinimums,
      streakCount: profile.streakCount,
      paydayScheduleType: (profile.paydayScheduleType as PaydayScheduleType) || "monthly",
      isFloatingPayday: paydayInfo.isFloatingPayday,
    };
  }

  public async getOrCreateDailyBudget(
    userId: string,
    dateStr: string,
    currentDsts: number
  ): Promise<DailyBudget> {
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
  }): Promise<Transaction> {
    const [tx] = await this.db
      .insert(transactions)
      .values({
        userId: params.userId,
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

  public async getTransaction(id: number): Promise<Transaction | null> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(eq(transactions.id, id))
      .limit(1);
    return rows[0] || null;
  }

  public async getLastActiveTransaction(userId: string): Promise<Transaction | null> {
    const rows = await this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          eq(transactions.status, "approved_spent")
        )
      )
      .orderBy(desc(transactions.createdAt))
      .limit(1);
    return rows[0] || null;
  }

  public async approveTransaction(transactionId: number): Promise<Transaction | null> {
    const tx = await this.getTransaction(transactionId);
    if (!tx || tx.status !== "pending_approval") return null;

    const [updatedTx] = await this.db
      .update(transactions)
      .set({ status: "approved_spent" })
      .where(eq(transactions.id, transactionId))
      .returning();

    const profile = await this.getProfile(tx.userId);
    const tz = profile?.timezone || "Europe/Kyiv";
    const todayStr = this.getTodayDateString(tx.createdAt, tz);

    const telemetry = await this.getFinancialTelemetry(tx.userId, tx.createdAt);
    const dsts = telemetry ? telemetry.dailySafeToSpend : tx.amount;
    const dailyBudget = await this.getOrCreateDailyBudget(tx.userId, todayStr, dsts);

    const newSpent = dailyBudget.spentAmount + tx.amount;
    await this.db
      .update(dailyBudgets)
      .set({
        spentAmount: newSpent,
        isOverdrawn: newSpent > dailyBudget.baseAllowance,
      })
      .where(eq(dailyBudgets.id, dailyBudget.id));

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
      .where(
        and(
          eq(impulseCooldowns.transactionId, transactionId),
          eq(impulseCooldowns.status, "pending")
        )
      );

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
      })
      .where(eq(transactions.id, transactionId))
      .returning();

    const profile = await this.getProfile(tx.userId);
    const tz = profile?.timezone || "Europe/Kyiv";
    const todayStr = this.getTodayDateString(tx.createdAt, tz);

    const telemetry = await this.getFinancialTelemetry(tx.userId, tx.createdAt);
    const dsts = telemetry ? telemetry.dailySafeToSpend : tx.amount;
    const dailyBudget = await this.getOrCreateDailyBudget(tx.userId, todayStr, dsts);

    const newSpent = dailyBudget.spentAmount + tx.amount;
    await this.db
      .update(dailyBudgets)
      .set({
        spentAmount: newSpent,
        isOverdrawn: true,
      })
      .where(eq(dailyBudgets.id, dailyBudget.id));

    // Reset streak on forced override
    if (profile) {
      await this.db
        .update(financialProfile)
        .set({ streakCount: 0 })
        .where(eq(financialProfile.userId, tx.userId));
    }

    await this.db
      .update(impulseCooldowns)
      .set({ status: "completed" })
      .where(
        and(
          eq(impulseCooldowns.transactionId, transactionId),
          eq(impulseCooldowns.status, "pending")
        )
      );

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
      .set({ status: "cancelled_mistake" })
      .where(eq(transactions.id, transactionId))
      .returning();

    const profile = await this.getProfile(userId);
    const tz = profile?.timezone || "Europe/Kyiv";
    const todayStr = this.getTodayDateString(tx.createdAt, tz);

    const existingBudget = await this.db
      .select()
      .from(dailyBudgets)
      .where(and(eq(dailyBudgets.userId, userId), eq(dailyBudgets.date, todayStr)))
      .limit(1);

    if (existingBudget.length > 0) {
      const budget = existingBudget[0];
      const newSpent = Math.max(0, budget.spentAmount - tx.amount);
      await this.db
        .update(dailyBudgets)
        .set({
          spentAmount: newSpent,
          isOverdrawn: newSpent > budget.baseAllowance,
        })
        .where(eq(dailyBudgets.id, budget.id));
    }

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

  public async depositToGoal(
    goalId: number,
    userId: string,
    amountCents: number
  ): Promise<FinancialGoal | null> {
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
  public async addExtraIncome(params: {
    userId: string;
    amountCents: number;
    source: string;
  }): Promise<ExtraIncome> {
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
  }> {
    const profile = await this.getProfile(userId);
    let start = startDate;

    if (!start && profile) {
      const paydayInfo = FinanceEngine.calculateDaysUntilPayday(
        endDate,
        profile.paydayDayOfMonth,
        {
          scheduleType: profile.paydayScheduleType as PaydayScheduleType,
          anchorDateStr: profile.paydayAnchorDate,
          secondDayOfMonth: profile.paydaySecondDay,
        }
      );
      start = paydayInfo.currentPeriodStartDate;
    }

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

    const validTxs = txRows.filter(
      (t) => t.status === "approved_spent" || t.status === "forced_override"
    );

    const savedTxs = txRows.filter((t) => t.status === "cancelled_saved");
    const savedCapitalCents = savedTxs.reduce((acc, t) => acc + t.amount, 0);
    const savedCount = savedTxs.length;

    const totalSpent = validTxs.reduce((acc, t) => acc + t.amount, 0);
    const categoryMap = new Map<
      string,
      { amount: number; count: number; items: string[] }
    >();

    const currency = profile?.currency || "UAH";

    for (const tx of validTxs) {
      const cat = tx.category || "general";
      const existing = categoryMap.get(cat) || {
        amount: 0,
        count: 0,
        items: [],
      };
      existing.amount += tx.amount;
      existing.count += 1;
      const formattedItem = `${tx.itemName} (${FinanceEngine.formatCents(tx.amount, currency)})`;
      if (!existing.items.includes(formattedItem)) {
        existing.items.push(formattedItem);
      }
      categoryMap.set(cat, existing);
    }

    const stats: CategoryStat[] = [];
    for (const [cat, data] of categoryMap.entries()) {
      const percentage = totalSpent > 0 ? Math.round((data.amount / totalSpent) * 100) : 0;
      stats.push({
        category: cat,
        amountCents: data.amount,
        percentage,
        count: data.count,
        sampleItems: data.items.slice(-3), // Show up to 3 most recent unique items
      });
    }

    // Sort descending by amount
    stats.sort((a, b) => b.amountCents - a.amountCents);

    return { stats, totalSpent, savedCapitalCents, savedCount };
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
    const rows = await this.db
      .select()
      .from(authorizedUsers)
      .where(eq(authorizedUsers.userId, userId))
      .limit(1);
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
  }): Promise<MonobankAccount> {
    const [created] = await this.db
      .insert(monobankAccounts)
      .values({
        userId: params.userId,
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
    const rows = await this.db
      .select()
      .from(monobankAccounts)
      .where(eq(monobankAccounts.userId, userId));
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

    const rows = await this.db
      .select()
      .from(monobankAccounts)
      .where(condition)
      .limit(1);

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
    await this.db
      .update(monobankAccounts)
      .set({ lastSyncTime })
      .where(eq(monobankAccounts.id, id));
  }

  /**
   * Records a confirmed Monobank card expense, updates daily budget, and returns telemetry context.
   * Deduplicates by externalId.
   */
  public async recordMonobankExpense(params: {
    userId: string;
    amountCents: number;
    itemName: string;
    category: string;
    externalId: string;
    cardLabel: string;
    transactionDate?: Date;
  }): Promise<{ transaction: Transaction; dsts: number; remainingToday: number } | null> {
    // 1. Check deduplication
    const existing = await this.db
      .select()
      .from(transactions)
      .where(eq(transactions.externalId, params.externalId))
      .limit(1);

    if (existing.length > 0) {
      return null;
    }

    const txDate = params.transactionDate || new Date();

    // 2. Insert transaction
    const [tx] = await this.db
      .insert(transactions)
      .values({
        userId: params.userId,
        amount: params.amountCents,
        itemName: params.itemName,
        category: params.category || "general",
        status: "approved_spent",
        isImpulseOverride: false,
        externalId: params.externalId,
        source: "monobank",
        cardLabel: params.cardLabel,
        createdAt: txDate,
      })
      .returning();

    // 3. Update daily budget
    const profile = await this.getProfile(params.userId);
    const tz = profile?.timezone || "Europe/Kyiv";
    const todayStr = this.getTodayDateString(txDate, tz);

    const telemetry = await this.getFinancialTelemetry(params.userId, txDate);
    const dsts = telemetry ? telemetry.dailySafeToSpend : params.amountCents;
    const dailyBudget = await this.getOrCreateDailyBudget(params.userId, todayStr, dsts);

    const newSpent = dailyBudget.spentAmount + params.amountCents;
    await this.db
      .update(dailyBudgets)
      .set({
        spentAmount: newSpent,
        isOverdrawn: newSpent > dailyBudget.baseAllowance,
      })
      .where(eq(dailyBudgets.id, dailyBudget.id));

    const remainingToday = Math.max(0, dsts - newSpent);

    return {
      transaction: tx,
      dsts,
      remainingToday,
    };
  }

  /**
   * Scans all linked Monobank accounts for active credit limits, recurring installments,
   * and loans (Sense Bank, A-Bank, Monobank installments).
   */
  public async scanUserMonobankCredits(userId: string): Promise<DetectedCreditItem[]> {
    const accounts = await this.getMonobankAccounts(userId);
    if (accounts.length === 0) {
      return [];
    }

    const existingObligations = await this.getFixedObligations(userId);
    const existingDebts = existingObligations.filter((o) => o.category === "debt");
    const profile = await this.getProfile(userId);
    const lang = (profile?.language as SupportedLanguage) || "en";

    const nowSec = Math.floor(Date.now() / 1000);
    const fromSec = nowSec - 30 * 86400; // 30 days back (Monobank API strict limit is 31 days)

    const allStatements: (MonobankStatementItem & { cardLabel?: string })[] = [];

    for (const acc of accounts) {
      try {
        const stmt = await MonobankService.getStatement({
          token: acc.token,
          accountId: acc.accountId || "0",
          fromSec,
          toSec: nowSec,
        });
        const labeled = stmt.map((s) => ({
          ...s,
          cardLabel: acc.accountName || (acc.maskedPan ? `••${acc.maskedPan.slice(-4)}` : undefined),
        }));
        allStatements.push(...labeled);
      } catch (err) {
        console.warn(`[Monobank Scan] Statement fetch warning for account ${acc.id}:`, err);
      }
    }

    const mappedAccounts: Array<{
      id: string;
      name: string;
      creditLimit: number;
      balance: number;
      maskedPan?: string[] | null;
    }> = [];

    const tokenGroups = new Map<string, typeof accounts>();
    for (const acc of accounts) {
      const list = tokenGroups.get(acc.token) || [];
      list.push(acc);
      tokenGroups.set(acc.token, list);
    }

    for (const [token, accs] of tokenGroups.entries()) {
      try {
        const clientInfo = await MonobankService.getClientInfo(token);
        for (const infoAcc of clientInfo.accounts) {
          if (infoAcc.currencyCode === 980) {
            const matchedLocal = accs.find(
              (a) =>
                a.accountId === infoAcc.id ||
                a.accountId === "0" ||
                (a.maskedPan && infoAcc.maskedPan?.includes(a.maskedPan))
            );
            const name = matchedLocal?.accountName || infoAcc.maskedPan?.[0] || t(lang, "mono_card_default_name");
            mappedAccounts.push({
              id: infoAcc.id,
              name,
              creditLimit: infoAcc.creditLimit,
              balance: infoAcc.balance,
              maskedPan: infoAcc.maskedPan,
            });
          }
        }
      } catch (err) {
        console.warn(`[Monobank Scan] clientInfo fetch note:`, err);
        for (const acc of accs) {
          mappedAccounts.push({
            id: acc.accountId,
            name: acc.accountName,
            creditLimit: 0,
            balance: 0,
          });
        }
      }
    }

    return MonobankService.detectCreditsAndInstallments({
      accounts: mappedAccounts,
      statementItems: allStatements,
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
    });
  }

  /**
   * Batch imports all unimported detected credit/installment items.
   */
  public async importAllMonobankCredits(
    userId: string,
    items: DetectedCreditItem[]
  ): Promise<FixedObligation[]> {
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

