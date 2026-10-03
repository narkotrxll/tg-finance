import { FinanceService } from "../engine/service.js";
import { MonobankService } from "../services/monobank.js";
import { MonobankAccount } from "../db/schema.js";
import { FinanceEngine } from "../engine/finance.js";
import { SupportedLanguage, t } from "../i18n/translations.js";

export type NotificationSender = (userId: string, message: string) => Promise<void>;

export class MonobankSyncScheduler {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private tokenLastCallTime = new Map<string, number>();

  constructor(
    private financeService: FinanceService,
    private notificationSender?: NotificationSender
  ) {}

  public setNotificationSender(sender: NotificationSender): void {
    this.notificationSender = sender;
  }

  public start(intervalMs: number = 65000): void {
    if (this.timer) return;
    this.isRunning = true;
    console.log(`💳 Starting Monobank Sync Scheduler (poll interval: ${Math.round(intervalMs / 1000)}s)...`);

    this.timer = setInterval(() => {
      this.pollAllAccounts().catch((err) => {
        console.error("Error in Monobank poll cycle:", err);
      });
    }, intervalMs);

    // Initial check after short delay
    setTimeout(() => {
      this.pollAllAccounts().catch(() => {});
    }, 5000);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.isRunning = false;
    console.log("🛑 Monobank Sync Scheduler stopped.");
  }

  /**
   * Polls all linked accounts across all users.
   */
  public async pollAllAccounts(): Promise<void> {
    if (!this.isRunning) return;

    try {
      const accounts = await this.financeService.getAllMonobankAccounts();
      if (accounts.length === 0) return;

      const now = Date.now();
      for (const account of accounts) {
        // Token could not be decrypted (encryption key changed) — the card must be re-linked.
        if (!account.token) continue;

        // Enforce 60s per token rate limit
        const lastCall = this.tokenLastCallTime.get(account.token) || 0;
        if (now - lastCall < 60000) {
          continue;
        }

        try {
          await this.syncAccount(account, { notify: true });
        } catch (err: any) {
          if (err.message === "RATE_LIMIT") {
            this.tokenLastCallTime.set(account.token, Date.now() + 30000);
          } else {
            console.error(`Monobank sync failed for account ${account.accountName} (${account.id}):`, err.message);
          }
        }
      }
    } catch (err) {
      console.error("Failed to load Monobank accounts during poll:", err);
    }
  }

  /**
   * Syncs a single account statement and processes new transactions.
   */
  public async syncAccount(
    account: MonobankAccount,
    options: { notify: boolean }
  ): Promise<number> {
    const nowSec = Math.floor(Date.now() / 1000);
    const isFirstSync = !account.lastSyncTime;

    // For first sync, look back 24 hours without spamming notifications
    const fromSec = isFirstSync
      ? nowSec - 86400
      : Math.max(nowSec - 86400 * 30, account.lastSyncTime!);

    // If less than 10 seconds elapsed since last sync, skip
    if (!isFirstSync && nowSec - fromSec < 10) {
      return 0;
    }

    this.tokenLastCallTime.set(account.token, Date.now());

    const items = await MonobankService.getStatement({
      token: account.token,
      accountId: account.accountId,
      fromSec,
      toSec: nowSec,
    });

    // Update last sync time
    await this.financeService.updateMonobankAccountSync(account.id, nowSec);

    if (!items || items.length === 0) {
      return 0;
    }

    // Sort chronologically (oldest first)
    items.sort((a, b) => a.time - b.time);

    let importedCount = 0;
    const profile = await this.financeService.getProfile(account.userId);
    const lang = (profile?.language as SupportedLanguage) || "en";
    const currency = profile?.currency || "UAH";

    for (const item of items) {
      // Only record expense debits (amount < 0)
      if (item.amount >= 0) continue;

      const amountCents = Math.abs(item.amount);
      const category = MonobankService.mapMccToCategory(item.mcc, item.description);
      const itemName = item.description?.trim() || t(lang, "mono_default_purchase");
      const txDate = new Date(item.time * 1000);

      const recordResult = await this.financeService.recordMonobankExpense({
        userId: account.userId,
        amountCents,
        itemName,
        category,
        externalId: item.id,
        cardLabel: account.accountName,
        transactionDate: txDate,
      });

      if (recordResult) {
        importedCount++;

        // Send instant Telegram notification if enabled and not initial silent backfill
        if (options.notify && !isFirstSync && this.notificationSender) {
          const categoryMeta = FinanceEngine.getCategoryMeta(category, lang);
          const formattedAmount = FinanceEngine.formatCents(amountCents, currency);
          const formattedDsts = FinanceEngine.formatCents(recordResult.remainingToday, currency);

          const cleanLabel = account.accountName.replace(/([*_`\[])/g, "\\$1");
          const cleanMerchant = itemName.replace(/([*_`\[])/g, "\\$1");

          const lines = [
            t(lang, "mono_notify_title", { label: cleanLabel }),
            t(lang, "mono_notify_merchant", { merchant: cleanMerchant }),
            t(lang, "mono_notify_category", { category: `${categoryMeta.icon} ${categoryMeta.title}` }),
            t(lang, "mono_notify_amount", { amount: `-${formattedAmount}` }),
            "━━━━━━━━━━━━━━━━━━",
            t(lang, "mono_notify_dsts_left", { remaining: formattedDsts }),
          ];

          try {
            await this.notificationSender(account.userId, lines.join("\n"));
          } catch (notifErr) {
            console.error(`Failed to send Monobank notification to user ${account.userId}:`, notifErr);
          }
        }
      }
    }

    return importedCount;
  }

  /**
   * Manual user-triggered sync for all cards linked to a specific user.
   */
  public async manualSyncUser(userId: string): Promise<{
    success: boolean;
    count: number;
    waitSeconds?: number;
    error?: string;
  }> {
    const accounts = await this.financeService.getMonobankAccounts(userId);
    if (accounts.length === 0) {
      return { success: true, count: 0 };
    }

    const now = Date.now();
    // Check if any token is rate-limited
    let minWaitMs = 0;
    for (const acc of accounts) {
      const lastCall = this.tokenLastCallTime.get(acc.token) || 0;
      const elapsed = now - lastCall;
      if (elapsed < 60000) {
        const wait = 60000 - elapsed;
        if (wait > minWaitMs) minWaitMs = wait;
      }
    }

    if (minWaitMs > 0) {
      return {
        success: false,
        count: 0,
        waitSeconds: Math.ceil(minWaitMs / 1000),
      };
    }

    let totalImported = 0;
    for (const acc of accounts) {
      try {
        const count = await this.syncAccount(acc, { notify: false });
        totalImported += count;
      } catch (err: any) {
        if (err.message === "RATE_LIMIT") {
          return { success: false, count: totalImported, waitSeconds: 60 };
        }
      }
    }

    return { success: true, count: totalImported };
  }
}
