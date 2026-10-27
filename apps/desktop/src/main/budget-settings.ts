/**
 * The budget's own settings: income, payday, savings mode, time zone. The same profile fields
 * the bot's settings change, so either program can be used to set them.
 */
import type { FinancialProfile } from "@bublik/core/db/schema.js";
import { deriveIncomeStreams, nextExpectedDate } from "@bublik/core/engine/cashflow.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { BudgetSettingsInputSchema, type BudgetSettings, type BudgetSettingsInput, type Payday } from "@shared/domain";
import { AppException } from "@shared/errors";

async function budgetProfile(finance: FinanceService): Promise<FinancialProfile> {
  const profile = await finance.getBudgetProfile();
  if (!profile) throw new AppException("noBudget", "There is no budget yet.");
  return profile;
}

function paydayOf(profile: FinancialProfile): Payday {
  switch (profile.paydayScheduleType) {
    case "twice_monthly":
      return { type: "twice_monthly", first: profile.paydayDayOfMonth || 15, second: profile.paydaySecondDay ?? 0 };
    case "biweekly":
      return { type: "biweekly", anchor: profile.paydayAnchorDate ?? new Date().toISOString().slice(0, 10) };
    case "monthly":
      if (profile.paydayDayOfMonth) return { type: "monthly", day: profile.paydayDayOfMonth };
      return { type: "last_day" };
    default:
      return { type: "last_day" };
  }
}

const SAVINGS_MODES = new Set(["normal", "moderate", "hardcore", "custom"]);

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export async function getBudgetSettings(finance: FinanceService, now: Date = new Date()): Promise<BudgetSettings> {
  const profile = await budgetProfile(finance);
  const telemetry = await finance.getFinancialTelemetry(profile.userId, now);
  const streams = deriveIncomeStreams(await finance.bank.getSalaryRecords(profile.userId, now));
  const mode = SAVINGS_MODES.has(profile.savingsMode) ? profile.savingsMode : "normal";
  return {
    monthlyIncomeCents: profile.monthlyIncome,
    monthlySavingsCents: profile.mandatorySavings,
    payday: paydayOf(profile),
    savingsMode: mode as BudgetSettings["savingsMode"],
    customDailyLimitCents: profile.customDailyLimit ?? null,
    timezone: profile.timezone,
    currency: profile.currency,
    mode: telemetry?.budgetMode ?? "income",
    nextPayday: (telemetry?.nextPayday ?? now).toISOString(),
    salaries: streams.map((stream) => ({
      label: stream.label,
      typicalDay: stream.typicalDay,
      expected: stream.expectedAmount,
      next: nextExpectedDate(stream, now).toISOString(),
    })),
  };
}

export async function saveBudgetSettings(finance: FinanceService, raw: BudgetSettingsInput): Promise<void> {
  const input = BudgetSettingsInputSchema.parse(raw);
  if (!isTimeZone(input.timezone)) throw new AppException("invalidInput", "Unknown time zone.");
  const profile = await budgetProfile(finance);
  const { payday } = input;
  await finance.setIncome({
    userId: profile.userId,
    monthlyIncomeCents: input.monthlyIncomeCents,
    mandatorySavingsCents: input.monthlySavingsCents,
    currency: profile.currency,
    timezone: input.timezone,
    paydayScheduleType: payday.type,
    paydayDayOfMonth: payday.type === "monthly" ? payday.day : payday.type === "twice_monthly" ? payday.first : 0,
    paydaySecondDay: payday.type === "twice_monthly" ? payday.second : null,
    paydayAnchorDate: payday.type === "biweekly" ? payday.anchor : null,
  });
  await finance.setSavingsMode(
    profile.userId,
    input.savingsMode,
    input.savingsMode === "custom" ? input.customDailyLimitCents : null
  );
}
