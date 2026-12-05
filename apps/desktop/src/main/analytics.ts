/**
 * The Analytics screen: the core's spending report with category titles in the UI language and
 * the household's members by name, one category up close, and limits per category.
 */
import { PICKABLE_CATEGORIES } from "@bublik/core/engine/categories.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { categoryReport, spendingReport, type ReportPreset, type ReportRange } from "@bublik/core/engine/reports.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { startOfLocalDay } from "@bublik/core/engine/time.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import type { Analytics, AnalyticsRange, CategoryLimits, CategoryReport, Language } from "@shared/domain";
import { AppException } from "@shared/errors";
import { toOperation } from "./operations";

const isLimitable = (category: string) => (PICKABLE_CATEGORIES as readonly string[]).includes(category);
const titleOf = (category: string, language: Language) =>
  FinanceEngine.getCategoryMeta(category, language as SupportedLanguage).title;

/** Two local days become the stretch from the first one's midnight to the end of the second (at most now). */
function toRange(range: AnalyticsRange, timeZone: string, now: Date): ReportPreset | ReportRange {
  if (typeof range === "string") return range;
  const midnight = (day: string, plusDays = 0) => {
    const [y, m, d] = day.split("-").map(Number);
    return startOfLocalDay(new Date(Date.UTC(y!, m! - 1, d! + plusDays, 12)), timeZone);
  };
  const from = midnight(range.from);
  const to = new Date(Math.min(now.getTime(), midnight(range.to, 1).getTime() - 1));
  if (to.getTime() < from.getTime()) throw new AppException("invalidInput", "The stretch starts in the future.");
  return { from, to };
}

export async function buildAnalytics(
  finance: FinanceService,
  range: AnalyticsRange,
  language: Language,
  now = new Date()
): Promise<Analytics | null> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return null;
  const report = await spendingReport(finance, profile.userId, toRange(range, profile.timezone, now), now);
  if (!report) return null;
  const members = await finance.household.getMembers(profile.userId);
  return {
    period: report.period,
    from: report.from.toISOString(),
    to: report.to.toISOString(),
    step: report.step,
    total: report.total,
    previousTotal: report.previousTotal,
    before: { from: report.before.from.toISOString(), to: report.before.to.toISOString() },
    categories: report.categories.map((c) => ({ ...c, title: titleOf(c.category, language) })),
    daily: report.daily,
    dailyLimit: report.dailyLimit,
    topMerchants: report.topMerchants,
    members: members.map((m) => ({
      id: m.userId,
      name: m.displayName,
      owner: m.role === "owner",
      // Operations from before the household had members carry no member and are the owner's.
      amount: (report.byMember[m.userId] ?? 0) + (m.userId === profile.userId ? (report.byMember[""] ?? 0) : 0),
    })),
    savedByDeclining: report.savedByDeclining,
  };
}

export async function buildCategoryReport(
  finance: FinanceService,
  category: string,
  range: AnalyticsRange,
  language: Language,
  now = new Date()
): Promise<CategoryReport | null> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return null;
  const report = await categoryReport(finance, profile.userId, category, toRange(range, profile.timezone, now), now);
  if (!report) return null;
  return {
    category,
    title: titleOf(category, language),
    from: report.from.toISOString(),
    to: report.to.toISOString(),
    amount: report.amount,
    previous: report.previous,
    before: { from: report.before.from.toISOString(), to: report.before.to.toISOString() },
    share: report.share,
    limit: report.limit,
    projected: report.projected,
    history: report.history.map((h) => ({ from: h.from.toISOString(), to: h.to.toISOString(), amount: h.amount })),
    merchants: report.merchants,
    operations: report.operations.map(({ tx }) => toOperation(tx, language)),
    limitable: isLimitable(category),
  };
}

/** Every category a limit can be set on, in the bot's order, with this period's spending. */
export async function getCategoryLimits(
  finance: FinanceService,
  language: Language,
  now = new Date()
): Promise<CategoryLimits> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return [];
  const report = await spendingReport(finance, profile.userId, "current", now);
  const limits = await finance.getCategoryLimits(profile.userId);
  return PICKABLE_CATEGORIES.map((category) => ({
    category,
    title: titleOf(category, language),
    spent: report?.categories.find((c) => c.category === category)?.amount ?? 0,
    limit: limits.get(category) ?? null,
  }));
}

export async function setCategoryLimit(
  finance: FinanceService,
  category: string,
  amountCents: number | null
): Promise<void> {
  const profile = await finance.getBudgetProfile();
  if (!profile) throw new AppException("noBudget", "There is no budget yet.");
  if (!isLimitable(category)) throw new AppException("invalidInput", `No limit can be set on ${category}.`);
  await finance.setCategoryLimit(profile.userId, category, amountCents);
}
