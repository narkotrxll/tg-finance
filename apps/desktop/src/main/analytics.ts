/**
 * The Analytics screen: the core's spending report with category titles in the UI language and
 * the household's members by name.
 */
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { spendingReport } from "@bublik/core/engine/reports.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import type { Analytics, Language } from "@shared/domain";

export async function buildAnalytics(
  finance: FinanceService,
  period: Analytics["period"],
  language: Language,
  now = new Date()
): Promise<Analytics | null> {
  const [profile] = await finance.getAllProfiles();
  if (!profile) return null;
  const report = await spendingReport(finance, profile.userId, period, now);
  if (!report) return null;
  const members = await finance.household.getMembers(profile.userId);
  return {
    period: report.period,
    from: report.from.toISOString(),
    to: report.to.toISOString(),
    total: report.total,
    previousTotal: report.previousTotal,
    categories: report.categories.map((c) => ({
      ...c,
      title: FinanceEngine.getCategoryMeta(c.category, language as SupportedLanguage).title,
    })),
    daily: report.daily,
    dailyLimit: report.dailyLimit,
    topMerchants: report.topMerchants,
    members: members.map((m) => ({
      id: m.userId,
      name: m.displayName,
      owner: m.role === "owner",
      amount: report.byMember[m.userId] ?? 0,
    })),
    savedByDeclining: report.savedByDeclining,
  };
}
