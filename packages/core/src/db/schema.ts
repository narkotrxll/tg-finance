import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

/**
 * expense — a purchase or a payment to someone outside the household;
 * refund — money returned by a merchant (reduces spending);
 * income — salary, cashback, money from other people;
 * transfer — between the household's own cards (ignored by the budget);
 * savings — to or from a jar / currency savings (ignored by spending);
 * cash_withdrawal — ATM; counted as spending, cash expenses typed later re-label it.
 */
export const TRANSACTION_KINDS = ["expense", "refund", "income", "transfer", "savings", "cash_withdrawal"] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

export const financialProfile = sqliteTable("financial_profile", {
  userId: text("user_id").primaryKey(),
  currency: text("currency").notNull().default("UAH"),
  timezone: text("timezone").notNull().default("Europe/Kyiv"),
  paydayScheduleType: text("payday_schedule_type", {
    enum: ["monthly", "last_day", "twice_monthly", "biweekly"],
  })
    .notNull()
    .default("monthly"),
  paydayDayOfMonth: integer("payday_day_of_month").default(0),
  paydayAnchorDate: text("payday_anchor_date"), // YYYY-MM-DD for biweekly cycles
  paydaySecondDay: integer("payday_second_day"), // for twice-monthly cycles (e.g. 15)
  monthlyIncome: integer("monthly_income").notNull(), // in cents
  mandatorySavings: integer("mandatory_savings").notNull().default(0), // in cents
  savingsMode: text("savings_mode", {
    enum: ["normal", "moderate", "hardcore", "custom"],
  })
    .notNull()
    .default("normal"),
  customDailyLimit: integer("custom_daily_limit"), // in cents (nullable)
  language: text("language", { enum: ["en", "uk", "ru"] })
    .notNull()
    .default("en"),
  streakCount: integer("streak_count").notNull().default(0),
  lastStreakDate: text("last_streak_date"), // YYYY-MM-DD
  digestEnabled: integer("digest_enabled", { mode: "boolean" }).notNull().default(true),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const fixedObligations = sqliteTable("fixed_obligations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  name: text("name").notNull(),
  amount: integer("amount").notNull(), // in cents
  dueDayOfMonth: integer("due_day_of_month").notNull().default(1),
  category: text("category", {
    enum: ["debt", "housing", "utilities", "sub"],
  }).notNull(),
  totalBalance: integer("total_balance"), // in cents (optional remaining balance)
  // Where the obligation came from: typed by hand or imported from Monobank.
  // A used credit limit is already visible in the card balance, so the balance-based budget skips it.
  source: text("source", {
    enum: ["manual", "credit_limit", "installment", "external_bank"],
  })
    .notNull()
    .default("manual"),
  // Normalized merchant texts (one per line) that identify the bank payments of this obligation,
  // e.g. water, gas and electricity companies for "Utilities".
  matchPattern: text("match_pattern"),
  // "variable": the amount changes every month (utilities) — the budget learns it from the
  // payments and accepts several payments per month; `amount` is then only the first estimate.
  amountMode: text("amount_mode", { enum: ["fixed", "variable"] })
    .notNull()
    .default("fixed"),
});

export const dailyBudgets = sqliteTable("daily_budgets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  date: text("date").notNull(), // YYYY-MM-DD
  baseAllowance: integer("base_allowance").notNull(), // in cents
  spentAmount: integer("spent_amount").notNull().default(0), // in cents
  isOverdrawn: integer("is_overdrawn", { mode: "boolean" }).notNull().default(false),
});

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  amount: integer("amount").notNull(), // in cents
  category: text("category").notNull().default("general"),
  itemName: text("item_name").notNull(),
  status: text("status", {
    enum: ["pending_approval", "approved_spent", "cancelled_saved", "forced_override", "cancelled_mistake"],
  })
    .notNull()
    .default("pending_approval"),
  isImpulseOverride: integer("is_impulse_override", { mode: "boolean" }).notNull().default(false),
  externalId: text("external_id"),
  source: text("source").default("manual"),
  cardLabel: text("card_label"),
  // What the money movement is. Only expenses, refunds and cash withdrawals change spending.
  kind: text("kind", { enum: TRANSACTION_KINDS }).notNull().default("expense"),
  direction: text("direction", { enum: ["out", "in"] })
    .notNull()
    .default("out"),
  // Telegram ID of the household member who paid (or received) the money.
  memberId: text("member_id"),
  accountRef: integer("account_ref"), // monobank_accounts.id
  mcc: integer("mcc"),
  counterIban: text("counter_iban"),
  counterName: text("counter_name"),
  isHold: integer("is_hold", { mode: "boolean" }).notNull().default(false),
  originalAmount: integer("original_amount"), // in the card currency when it is not UAH
  originalCurrency: integer("original_currency"), // ISO 4217 numeric
  obligationId: integer("obligation_id"), // fixed obligation paid by this transaction
  // Part of a manual expense paid with cash that was already counted at the ATM withdrawal.
  cashCovered: integer("cash_covered").notNull().default(0),
  isSalary: integer("is_salary", { mode: "boolean" }).notNull().default(false),
  ruleId: integer("rule_id"), // merchant rule that classified this transaction
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const savedCapital = sqliteTable("saved_capital", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  transactionId: integer("transaction_id")
    .notNull()
    .references(() => transactions.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  amount: integer("amount").notNull(), // in cents
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const impulseCooldowns = sqliteTable("impulse_cooldowns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  transactionId: integer("transaction_id")
    .notNull()
    .references(() => transactions.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
  chatId: text("chat_id").notNull(),
  triggerAt: integer("trigger_at").notNull(), // Unix ms
  status: text("status", {
    enum: ["pending", "completed", "cancelled", "expired", "resolved"],
  })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at")
    .notNull()
    .$defaultFn(() => Date.now()),
});

export const financialGoals = sqliteTable("financial_goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  name: text("name").notNull(),
  targetAmount: integer("target_amount").notNull(), // in cents
  currentAmount: integer("current_amount").notNull().default(0), // in cents
  // Monobank jar whose balance is the goal progress (monobank_accounts.id).
  jarAccountRef: integer("jar_account_ref"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const extraIncomes = sqliteTable("extra_incomes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  amount: integer("amount").notNull(), // in cents
  source: text("source").notNull().default("Дополнительный доход"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const authorizedUsers = sqliteTable("authorized_users", {
  userId: text("user_id").primaryKey(),
  authorizedAt: integer("authorized_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const monobankAccounts = sqliteTable("monobank_accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  token: text("token").notNull(),
  accountName: text("account_name").notNull(),
  accountId: text("account_id").notNull(),
  maskedPan: text("masked_pan"),
  currencyCode: integer("currency_code").notNull().default(980),
  lastSyncTime: integer("last_sync_time"), // Unix seconds
  // Household member who linked the card (their Telegram ID).
  memberId: text("member_id"),
  iban: text("iban"),
  accountType: text("account_type"), // black, white, platinum, iron, fop, yellow, eAid, jar...
  isJar: integer("is_jar", { mode: "boolean" }).notNull().default(false),
  // Untracked accounts are ignored by the budget (e.g. a business or a currency account).
  isTracked: integer("is_tracked", { mode: "boolean" }).notNull().default(true),
  balance: integer("balance"), // minor units of the account currency, includes the credit limit
  creditLimit: integer("credit_limit").notNull().default(0),
  balanceUpdatedAt: integer("balance_updated_at"), // Unix seconds
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Family access. The household ID is the Telegram ID of the owner, whose financial_profile
 * row holds the shared budget. Members see and change the same data.
 */
export const householdMembers = sqliteTable("household_members", {
  userId: text("user_id").primaryKey(),
  householdId: text("household_id").notNull(),
  role: text("role", { enum: ["owner", "member"] })
    .notNull()
    .default("member"),
  displayName: text("display_name"),
  // Which of the partner's card payments this member is told about right away.
  partnerAlerts: text("partner_alerts", { enum: ["all", "large", "off"] })
    .notNull()
    .default("large"),
  // What this member may spend between paydays (cents); it warns and leaves the daily limit as is.
  spendingLimit: integer("spending_limit"),
  joinedAt: integer("joined_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const householdInvites = sqliteTable("household_invites", {
  code: text("code").primaryKey(),
  householdId: text("household_id").notNull(),
  createdBy: text("created_by").notNull(),
  expiresAt: integer("expires_at").notNull(), // Unix ms
  usedBy: text("used_by"),
  usedAt: integer("used_at"), // Unix ms
});

/**
 * What the household taught the bot about a merchant or a counterparty:
 * a category, a kind ("this is a transfer between us") or "this is a salary".
 */
export const merchantRules = sqliteTable("merchant_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  householdId: text("household_id").notNull(),
  matchField: text("match_field", {
    enum: ["counter_iban", "counter_edrpou", "description"],
  }).notNull(),
  matchValue: text("match_value").notNull(),
  category: text("category"),
  kind: text("kind", { enum: TRANSACTION_KINDS }),
  isSalary: integer("is_salary", { mode: "boolean" }).notNull().default(false),
  label: text("label"), // e.g. "Salary (Anna)"
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Which program syncs the bank right now, when the bot and the desktop app share one database:
 * one row, renewed on every sync tick by its holder.
 */
export const syncLease = sqliteTable("sync_lease", {
  id: integer("id").primaryKey(),
  holder: text("holder").notNull(),
  renewedAt: integer("renewed_at", { mode: "timestamp_ms" }).notNull(),
});

/** How much a category may take between two paydays; it warns, the daily limit stays as it is. */
export const categoryLimits = sqliteTable("category_limits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  category: text("category").notNull(),
  amount: integer("amount").notNull(), // in cents
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Bank operations that must not be imported again: ones the household deleted, and second copies
 * of an operation the bank lists twice (a card paid with by a partner through shared access shows
 * the payment under two ids). A copy points at the operation it repeats.
 */
export const skippedBankOperations = sqliteTable("skipped_bank_operations", {
  userId: text("user_id").notNull(),
  externalId: text("external_id").notNull(),
  reason: text("reason", { enum: ["deleted", "duplicate"] }).notNull(),
  /** The stored operation this one repeats (for a duplicate). */
  transactionId: integer("transaction_id"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** A fixed obligation that was paid for a given month ("YYYY-MM"). */
export const obligationPayments = sqliteTable("obligation_payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  obligationId: integer("obligation_id")
    .notNull()
    .references(() => fixedObligations.id, { onDelete: "cascade" }),
  householdId: text("household_id").notNull(),
  periodKey: text("period_key").notNull(),
  transactionId: integer("transaction_id"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type FinancialProfile = typeof financialProfile.$inferSelect;
export type NewFinancialProfile = typeof financialProfile.$inferInsert;

export type FixedObligation = typeof fixedObligations.$inferSelect;
export type NewFixedObligation = typeof fixedObligations.$inferInsert;

export type DailyBudget = typeof dailyBudgets.$inferSelect;
export type NewDailyBudget = typeof dailyBudgets.$inferInsert;

export type Transaction = typeof transactions.$inferSelect;
export type NewTransaction = typeof transactions.$inferInsert;

export type SavedCapital = typeof savedCapital.$inferSelect;
export type NewSavedCapital = typeof savedCapital.$inferInsert;

export type ImpulseCooldown = typeof impulseCooldowns.$inferSelect;
export type NewImpulseCooldown = typeof impulseCooldowns.$inferInsert;

export type FinancialGoal = typeof financialGoals.$inferSelect;
export type NewFinancialGoal = typeof financialGoals.$inferInsert;

export type ExtraIncome = typeof extraIncomes.$inferSelect;
export type NewExtraIncome = typeof extraIncomes.$inferInsert;

export type AuthorizedUser = typeof authorizedUsers.$inferSelect;
export type NewAuthorizedUser = typeof authorizedUsers.$inferInsert;

export type MonobankAccount = typeof monobankAccounts.$inferSelect;
export type NewMonobankAccount = typeof monobankAccounts.$inferInsert;

export type HouseholdMember = typeof householdMembers.$inferSelect;
export type HouseholdInvite = typeof householdInvites.$inferSelect;
export type MerchantRule = typeof merchantRules.$inferSelect;
export type SkippedBankOperation = typeof skippedBankOperations.$inferSelect;
export type NewMerchantRule = typeof merchantRules.$inferInsert;
export type ObligationPayment = typeof obligationPayments.$inferSelect;
export type CategoryLimit = typeof categoryLimits.$inferSelect;
