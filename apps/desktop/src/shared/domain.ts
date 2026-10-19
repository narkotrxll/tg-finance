/**
 * Data that crosses the IPC boundary. Amounts are integer cents, dates are ISO strings.
 */
import { z } from "zod";

export const LANGUAGES = ["uk", "ru", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

export const SettingsSchema = z.object({
  theme: z.enum(["system", "dark", "light"]),
  /** null follows the system language. */
  language: z.enum(LANGUAGES).nullable(),
  /**
   * The Telegram bot's database the app works on, or null for the app's own database.
   * Set only by the main process after the person picks the file in a system dialog.
   */
  databasePath: z.string().nullable(),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** What the page may change; the database is chosen through the setup channels. */
export const SettingsPatchSchema = SettingsSchema.pick({ theme: true, language: true }).partial().strict();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = { theme: "system", language: null, databasePath: null };

export const CURRENCIES = ["UAH", "USD", "EUR", "PLN"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CreateBudgetInputSchema = z
  .object({
    /** Typical monthly income in cents. */
    monthlyIncomeCents: z.number().int().positive().max(100_000_000_00),
    payday: z.discriminatedUnion("type", [
      z.object({ type: z.literal("monthly"), day: z.number().int().min(1).max(31) }),
      z.object({ type: z.literal("last_day") }),
    ]),
    currency: z.enum(CURRENCIES),
  })
  .strict();
export type CreateBudgetInput = z.infer<typeof CreateBudgetInputSchema>;

export const AppInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  electron: z.string(),
  platform: z.string(),
  systemLanguages: z.array(z.string()),
  /** Started with BUBLIK_DEMO=1: the data is made up and lives only in memory. */
  demo: z.boolean(),
});
export type AppInfo = z.infer<typeof AppInfoSchema>;

const cents = z.number().int();

export const RecentOperationSchema = z.object({
  id: z.number().int(),
  date: z.string(),
  title: z.string(),
  category: z.string(),
  categoryTitle: z.string(),
  icon: z.string(),
  /** What the operation counts as spending (0 for transfers, income and savings). */
  spending: cents,
  amount: cents,
  direction: z.enum(["in", "out"]),
});
export type RecentOperation = z.infer<typeof RecentOperationSchema>;

export const BudgetSummarySchema = z.object({
  currency: z.string(),
  mode: z.enum(["income", "balance"]),
  today: z.object({ limit: cents, spent: cents, remaining: cents }),
  payday: z.object({ date: z.string(), days: z.number().int() }),
  week: z.object({ spent: cents, limit: cents }),
  period: z.object({ spent: cents, free: cents, remaining: cents, shortfall: cents }),
  bank: z
    .object({
      onCards: cents,
      reservedBills: cents,
      savingsReserve: cents,
      updatedAt: z.string().nullable(),
    })
    .nullable(),
  saved: cents,
  streak: z.number().int(),
  recent: z.array(RecentOperationSchema),
});
export type BudgetSummary = z.infer<typeof BudgetSummarySchema>;

/** A Monobank personal token: letters, digits, "-" and "_" (about 44 characters). */
export const MonobankTokenSchema = z
  .string()
  .trim()
  .regex(/^[\w-]{20,200}$/);

export const BankAccountSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** Last four digits of the card, when it has one (jars have none). */
  last4: z.string().nullable(),
  /** ISO 4217 letters ("UAH"); the numeric code when it is not a known one. */
  currency: z.string(),
  /** Money of the account itself, without the credit limit; null until Monobank reports it. */
  balance: cents.nullable(),
  creditLimit: cents,
  isJar: z.boolean(),
  /** Untracked accounts (a business or a currency account) do not count in the budget. */
  isTracked: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type BankAccount = z.infer<typeof BankAccountSchema>;

export const BankStateSchema = z.object({
  accounts: z.array(BankAccountSchema),
  /** The bot's database is open: the bot links cards and syncs them, the app only shows them. */
  managedByBot: z.boolean(),
});
export type BankState = z.infer<typeof BankStateSchema>;
