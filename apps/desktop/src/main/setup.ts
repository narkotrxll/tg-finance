/**
 * First launch: a new budget in the app, or the Telegram bot's existing database.
 */
import { existsSync } from "node:fs";
import type { CreateBudgetInput } from "@shared/domain";
import type { Language } from "@shared/domain";
import { AppException } from "@shared/errors";
import { isBublikDatabase, type BudgetStore } from "./budget-store";

/** The household of a budget created in the app (the bot uses the owner's Telegram id). */
export const DESKTOP_HOUSEHOLD = "desktop";

export async function createBudget(store: BudgetStore, input: CreateBudgetInput, language: Language): Promise<void> {
  const finance = store.finance;
  if ((await finance.getAllProfiles()).length > 0) {
    throw new AppException("alreadySetUp", "This database already has a budget.");
  }
  await finance.setIncome({
    userId: DESKTOP_HOUSEHOLD,
    monthlyIncomeCents: input.monthlyIncomeCents,
    currency: input.currency,
    paydayScheduleType: input.payday.type,
    paydayDayOfMonth: input.payday.type === "monthly" ? input.payday.day : 0,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Kyiv",
    language,
  });
}

/** Checks a file the person picked before the app switches to it. */
export function assertBotDatabase(filePath: string): void {
  if (!existsSync(filePath) || !isBublikDatabase(filePath)) {
    throw new AppException("notBublikDatabase", "This file is not a Bublik bot database.");
  }
}
