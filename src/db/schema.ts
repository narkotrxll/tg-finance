import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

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
  digestEnabled: integer("digest_enabled", { mode: "boolean" })
    .notNull()
    .default(true),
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
});

export const dailyBudgets = sqliteTable("daily_budgets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id")
    .notNull()
    .references(() => financialProfile.userId, { onDelete: "cascade" }),
  date: text("date").notNull(), // YYYY-MM-DD
  baseAllowance: integer("base_allowance").notNull(), // in cents
  spentAmount: integer("spent_amount").notNull().default(0), // in cents
  isOverdrawn: integer("is_overdrawn", { mode: "boolean" })
    .notNull()
    .default(false),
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
    enum: [
      "pending_approval",
      "approved_spent",
      "cancelled_saved",
      "forced_override",
      "cancelled_mistake",
    ],
  }).notNull().default("pending_approval"),
  isImpulseOverride: integer("is_impulse_override", { mode: "boolean" })
    .notNull()
    .default(false),
  externalId: text("external_id"),
  source: text("source").default("manual"),
  cardLabel: text("card_label"),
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
  }).notNull().default("pending"),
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
