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
});
export type Settings = z.infer<typeof SettingsSchema>;

export const SettingsPatchSchema = SettingsSchema.partial().strict();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = { theme: "system", language: null };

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
