import { FinanceService } from "@bublik/core/engine/service.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { DATE_LOCALES, SupportedLanguage, escapeMarkdown, t } from "@bublik/core/i18n/translations.js";

export type DigestSendHandler = (userId: string, message: string) => Promise<void>;

export class DigestManager {
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;
  private sendHandler: DigestSendHandler | null = null;
  private sentMarkers = new Set<string>();

  constructor(private financeService: FinanceService) {}

  public setHandler(handler: DigestSendHandler) {
    this.sendHandler = handler;
  }

  /**
   * Checks all users and dispatches morning (09:00) and evening (22:00) digests.
   */
  public async checkAndSendDigests(): Promise<void> {
    if (this.isProcessing || !this.sendHandler) return;
    this.isProcessing = true;

    try {
      const profiles = await this.financeService.getAllProfilesWithDigests();

      for (const profile of profiles) {
        // Someone who joined a partner's household gets the shared digest, not one for an old solo budget
        if (!(await this.financeService.household.isActiveBudget(profile.userId))) continue;
        const tz = profile.timezone || "Europe/Kyiv";
        const now = new Date();

        let localHour = 0;
        let localMinute = 0;

        try {
          const timeParts = new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            hour: "numeric",
            minute: "numeric",
            hour12: false,
          }).formatToParts(now);

          for (const part of timeParts) {
            if (part.type === "hour") localHour = parseInt(part.value, 10);
            if (part.type === "minute") localMinute = parseInt(part.value, 10);
          }
        } catch {
          localHour = now.getHours();
          localMinute = now.getMinutes();
        }

        const dateStr = this.financeService.getTodayDateString(now, tz);

        // 1. MORNING DIGEST (09:00 - 09:30 window)
        if (localHour === 9 && localMinute <= 30) {
          const marker = `${profile.userId}:morning:${dateStr}`;
          if (!this.sentMarkers.has(marker)) {
            this.sentMarkers.add(marker);
            await this.sendMorningDigest(profile.userId);
          }
        }

        // 2. EVENING DIGEST (22:00 - 22:30 window)
        if (localHour === 22 && localMinute <= 30) {
          const marker = `${profile.userId}:evening:${dateStr}`;
          if (!this.sentMarkers.has(marker)) {
            this.sentMarkers.add(marker);
            await this.sendEveningDigest(profile.userId);
          }
        }
      }

      // Cleanup markers older than 3 days
      if (this.sentMarkers.size > 2000) {
        this.sentMarkers.clear();
      }
    } catch (err) {
      console.error("Error in DigestManager check:", err);
    } finally {
      this.isProcessing = false;
    }
  }

  public async buildMorningDigest(userId: string): Promise<string | null> {
    const telemetry = await this.financeService.getFinancialTelemetry(userId);
    if (!telemetry) return null;

    const lang = (telemetry.language as SupportedLanguage) || "en";
    const currency = telemetry.currency;
    const lines = [
      t(lang, "digest_morning_intro"),
      t(lang, "digest_line_dsts", { amount: FinanceEngine.formatCents(telemetry.dailySafeToSpend, currency) }),
      t(lang, "digest_line_weekly", { amount: FinanceEngine.formatCents(telemetry.weeklyRemaining, currency) }),
      t(lang, "digest_line_days", { days: telemetry.daysUntilPayday }),
    ];

    if (telemetry.savingsMode !== "normal") {
      const modeKey =
        telemetry.savingsMode === "moderate"
          ? "mode_moderate_name"
          : telemetry.savingsMode === "hardcore"
            ? "mode_hardcore_name"
            : "mode_custom_name";
      lines.push(t(lang, "digest_line_mode", { mode: t(lang, modeKey) }));
    }

    if (telemetry.streakCount > 0) {
      lines.push(t(lang, "digest_line_streak", { count: telemetry.streakCount }));
    }

    // Bills due in the next 3 days (balance mode knows exactly which are still unpaid)
    const soon = (telemetry.bank?.upcomingObligations || []).filter(
      (o) => o.date.getTime() - Date.now() < 3 * 24 * 60 * 60 * 1000
    );
    for (const bill of soon.slice(0, 3)) {
      lines.push(
        t(lang, bill.overdue ? "digest_line_bill_overdue" : "digest_line_bill_soon", {
          name: escapeMarkdown(bill.label),
          amount: FinanceEngine.formatCents(bill.amount, currency),
          date: bill.date.toLocaleDateString(DATE_LOCALES[lang], { day: "numeric", month: "long" }),
        })
      );
    }

    const goals = await this.financeService.getGoals(userId);
    if (goals.length > 0) {
      const topGoal = goals[0];
      const percent = topGoal.targetAmount > 0 ? Math.round((topGoal.currentAmount / topGoal.targetAmount) * 100) : 0;
      lines.push(t(lang, "digest_line_goal", { name: escapeMarkdown(topGoal.name), percent }));
    }

    return `${lines.join("\n")}\n\n${t(lang, "digest_morning_footer")}`;
  }

  public async buildEveningDigest(userId: string): Promise<string | null> {
    const telemetry = await this.financeService.getFinancialTelemetry(userId);
    if (!telemetry) return null;

    // Update streak for the day
    await this.financeService.checkAndUpdateStreak(userId);
    const updatedTelemetry = await this.financeService.getFinancialTelemetry(userId);
    const streak = updatedTelemetry?.streakCount ?? telemetry.streakCount;

    const lang = (telemetry.language as SupportedLanguage) || "en";
    const currency = telemetry.currency;
    const isWithin = telemetry.todaySpent <= telemetry.dailySafeToSpend;
    const diff = FinanceEngine.formatCents(Math.abs(telemetry.dailySafeToSpend - telemetry.todaySpent), currency);

    const lines = [
      t(lang, "digest_evening_intro"),
      t(lang, "digest_line_spent", {
        spent: FinanceEngine.formatCents(telemetry.todaySpent, currency),
        allowance: FinanceEngine.formatCents(telemetry.dailySafeToSpend, currency),
      }),
      t(lang, isWithin ? "digest_within_limit" : "digest_over_limit", { amount: diff }),
      t(lang, "digest_line_streak", { count: streak }),
    ];

    // Who spent what today, when the budget is shared
    const members = await this.financeService.household.getMembers(userId);
    if (members.length > 1 && telemetry.spentTodayByMember) {
      const parts = members
        .map((m) => {
          const spent = telemetry.spentTodayByMember![m.userId] || 0;
          return `${escapeMarkdown(m.displayName || "—")}: ${FinanceEngine.formatCents(spent, currency)}`;
        })
        .join(" · ");
      lines.push(t(lang, "digest_line_by_member", { parts }));
    }

    return `${lines.join("\n")}\n\n${t(lang, "digest_evening_footer")}`;
  }

  private async sendMorningDigest(userId: string): Promise<void> {
    const message = await this.buildMorningDigest(userId);
    if (!message || !this.sendHandler) return;
    try {
      await this.sendHandler(userId, message);
    } catch (err) {
      console.error(`Failed to send morning digest to ${userId}:`, err);
    }
  }

  private async sendEveningDigest(userId: string): Promise<void> {
    const message = await this.buildEveningDigest(userId);
    if (!message || !this.sendHandler) return;
    try {
      await this.sendHandler(userId, message);
    } catch (err) {
      console.error(`Failed to send evening digest to ${userId}:`, err);
    }
  }

  public start(intervalMs = 60000) {
    if (this.timer) return;
    this.timer = setInterval(async () => {
      await this.checkAndSendDigests();
    }, intervalMs);
  }

  public stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
