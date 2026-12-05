/**
 * Keeps linked Monobank cards in sync: polls statements within Monobank's limits (one request per
 * token per minute), accepts webhook pushes, and records each operation in the ledger.
 *
 * Messages are optional and up to the host: the Telegram bot sends them to chats with buttons,
 * the desktop app only redraws. `Extra` is whatever the host attaches to a message (the bot's keyboard).
 */
import type { MonobankAccount, Transaction } from "../db/schema.js";
import { isLocalMember } from "../engine/household.js";
import { categoryLimitState } from "../engine/reports.js";
import type { RecordOperationResult } from "../engine/bank_ledger.js";
import type { FinanceService } from "../engine/service.js";
import type { FinancialTelemetry } from "../engine/types.js";
import { SupportedLanguage, t, TranslationDictionary } from "../i18n/translations.js";
import { currencyRates, UAH } from "./currency.js";
import { MonobankService, type MonobankStatementItem } from "./monobank.js";

export type NotificationSender<Extra = never> = (userId: string, message: string, extra?: Extra) => Promise<void>;

/** What a host needs to describe one new card operation. */
export interface OperationNotice {
  tx: Transaction;
  lang: SupportedLanguage;
  currency: string;
  /** Who paid, shown when the household has more than one member. */
  memberName: string | null;
  telemetry: FinancialTelemetry | null;
  obligationName: string | null;
  hasObligations: boolean;
  /** The operation's category against its limit for the period, when it has one. */
  categoryLimit: { spent: number; limit: number } | null;
}

export type OperationMessageBuilder<Extra> = (notice: OperationNotice) => { message: string; extra?: Extra };

export interface MonobankSyncOptions<Extra> {
  notificationSender?: NotificationSender<Extra>;
  /** Builds the message about a new operation; without it no per-operation messages are sent. */
  operationMessage?: OperationMessageBuilder<Extra>;
  /** Called after operations or balances were stored, so a host can refresh what it shows. */
  onDataChanged?: () => void;
  /**
   * Who this sync is, when the bot and the desktop app may share one database: only one of them
   * polls Monobank at a time. The preferred one (the bot) takes over whenever it runs.
   */
  lease?: { holder: string; preferred: boolean };
}

/** How long the program that syncs the bank may stay quiet before the other one takes over. */
export const SYNC_LEASE_TTL_MS = 90_000;

/** Monobank allows one statement or client-info request per token per minute. */
const TOKEN_COOLDOWN_MS = 61_000;
/** Without a webhook every card is polled about once a minute (one card per token per minute). */
const POLL_INTERVAL_MS = 60_000;
/** With a working webhook polling only double-checks, twice an hour. */
const WEBHOOK_RECHECK_MS = 30 * 60_000;
const CLIENT_INFO_INTERVAL_MS = 30 * 60_000;
/** Holds can settle with another amount days later: re-read the last 3 days every 6 hours. */
const DEEP_SYNC_INTERVAL_MS = 6 * 60 * 60_000;
const DEEP_SYNC_SECONDS = 3 * 86400;
/** Monobank returns at most 31 days + 1 hour per request and at most 500 operations. */
const MAX_WINDOW_SECONDS = 31 * 86400;
const STATEMENT_PAGE_LIMIT = 500;
/** Re-read a few minutes before the cursor: operations can appear with a slightly older time. */
const OVERLAP_SECONDS = 10 * 60;
/** Older operations are imported silently (first sync, catching up after the computer was off). */
const NOTIFY_MAX_AGE_SECONDS = 30 * 60;
/** A payment to a person waits a little: if it was a transfer to the partner, it is not spending. */
const P2P_NOTIFY_DELAY_MS = 3 * 60_000;
const LARGE_PAYMENT_CENTS = 100_000;
/** After failed requests a token waits longer and longer, up to this. */
const MAX_BACKOFF_MS = 30 * 60_000;
/** Tell the household once when the bank has not answered for this long. */
const SYNC_DOWN_ALERT_MS = 2 * 60 * 60_000;
/** While a token keeps failing, the log repeats the error only every N attempts. */
const LOG_EVERY_N_FAILURES = 10;

interface TokenHealth {
  failures: number;
  since: number;
  lastError: string;
  alerted: boolean;
}

export class MonobankSync<Extra = never> {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;
  private isTicking = false;
  private tokenLastCallTime = new Map<string, number>();
  private lastPolledAt = new Map<number, number>();
  private lastClientInfoAt = new Map<string, number>();
  private lastDeepSyncAt = new Map<number, number>();
  private windowLimit = new Map<number, number>();
  private webhookActive = new Map<string, boolean>();
  private pendingTimers = new Set<NodeJS.Timeout>();
  /** Operations are stored one batch at a time (webhook and polling may arrive together). */
  private processing: Promise<unknown> = Promise.resolve();
  private webhookUrl: string | null = null;
  private health = new Map<string, TokenHealth>();
  private notificationSender?: NotificationSender<Extra>;
  private readonly operationMessage?: OperationMessageBuilder<Extra>;
  private readonly onDataChanged?: () => void;
  private readonly lease?: { holder: string; preferred: boolean };
  private tickMs = 15_000;

  constructor(
    private financeService: FinanceService,
    options: MonobankSyncOptions<Extra> = {}
  ) {
    this.notificationSender = options.notificationSender;
    this.operationMessage = options.operationMessage;
    this.onDataChanged = options.onDataChanged;
    this.lease = options.lease;
  }

  public setNotificationSender(sender: NotificationSender<Extra>): void {
    this.notificationSender = sender;
  }

  /** Public HTTPS address Monobank should POST new operations to (see src/server/http.ts). */
  public setWebhookUrl(url: string | null): void {
    this.webhookUrl = url;
  }

  public start(tickMs: number = 15_000): void {
    if (this.timer) return;
    this.isRunning = true;
    this.tickMs = tickMs;
    console.log(
      `💳 Starting Monobank sync (${
        this.webhookUrl ? "webhook; polling once a minute until Monobank accepts it" : "polling about once a minute"
      })...`
    );
    this.timer = setInterval(() => {
      this.pollAllAccounts().catch((err) => console.error("Error in Monobank poll cycle:", err));
    }, tickMs);
    setTimeout(() => {
      this.pollAllAccounts().catch(() => {});
    }, 5000);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const timer of this.pendingTimers) clearTimeout(timer);
    this.pendingTimers.clear();
    this.isRunning = false;
    console.log("🛑 Monobank Sync Scheduler stopped.");
  }

  /** Whether this program polls now, or the other one sharing the database does (see `lease`). */
  private async mayPoll(): Promise<boolean> {
    if (!this.lease) return true;
    // Quiet for a few ticks: the other program has stopped, and this one takes over.
    const ttlMs = Math.max(SYNC_LEASE_TTL_MS, this.tickMs * 4);
    return this.financeService.claimSyncLease(this.lease.holder, { preferred: this.lease.preferred, ttlMs });
  }

  /** A request made outside the scheduler (linking a card) still counts against the token's minute. */
  public noteTokenCall(token: string): void {
    this.tokenLastCallTime.set(token.trim(), Date.now());
    this.lastClientInfoAt.set(token.trim(), Date.now());
  }

  private tokenFree(token: string, now = Date.now()): boolean {
    return now - (this.tokenLastCallTime.get(token) || 0) >= TOKEN_COOLDOWN_MS;
  }

  /**
   * One scheduler tick: every token gets at most one request — a client-info refresh
   * (balances, new jars, webhook check) or the statement of its most overdue card.
   */
  public async pollAllAccounts(): Promise<void> {
    if (!this.isRunning || this.isTicking) return;
    this.isTicking = true;
    try {
      if (!(await this.mayPoll())) return;
      const byToken = this.groupByToken(await this.financeService.getAllMonobankAccounts());
      const now = Date.now();
      for (const [token, accounts] of byToken) {
        if (!this.tokenFree(token, now)) continue;
        try {
          if (now - (this.lastClientInfoAt.get(token) || 0) >= CLIENT_INFO_INTERVAL_MS) {
            await this.refreshClientInfo(token, accounts);
            await this.recordSuccess(token, accounts);
            continue;
          }
          const interval = this.webhookActive.get(token) ? WEBHOOK_RECHECK_MS : POLL_INTERVAL_MS;
          const due = accounts
            .filter((a) => !a.isJar && a.isTracked)
            .filter((a) => now - (this.lastPolledAt.get(a.id) || 0) >= interval)
            .sort((a, b) => (this.lastPolledAt.get(a.id) || 0) - (this.lastPolledAt.get(b.id) || 0));
          if (due.length > 0) {
            await this.syncAccount(due[0], { notify: true });
            await this.recordSuccess(token, accounts);
          }
        } catch (err: any) {
          if (err?.message === "RATE_LIMIT") {
            this.tokenLastCallTime.set(token, Date.now() + 30_000);
          } else {
            await this.recordFailure(token, accounts, err);
          }
        }
      }
    } catch (err) {
      console.error("Failed to load Monobank accounts during poll:", err);
    } finally {
      this.isTicking = false;
    }
  }

  /**
   * A failed request (no internet, Monobank down, revoked token): wait longer before the next try,
   * log the error once instead of every minute, and tell the card owner if it lasts for hours.
   */
  private async recordFailure(token: string, accounts: MonobankAccount[], err: any): Promise<void> {
    const now = Date.now();
    const message = String(err?.message || err);
    const h = this.health.get(token) || { failures: 0, since: now, lastError: "", alerted: false };
    h.failures++;
    const name = accounts[0]?.accountName;
    if (h.failures === 1 || message !== h.lastError) {
      console.error(`Monobank sync failed (${name}): ${message}`);
    } else if (h.failures % LOG_EVERY_N_FAILURES === 0) {
      const minutes = Math.round((now - h.since) / 60_000);
      console.error(`Monobank sync still failing (${name}): ${message}; ${h.failures} attempts in ${minutes} min`);
    }
    h.lastError = message;
    this.health.set(token, h);

    const backoff = Math.min(MAX_BACKOFF_MS, TOKEN_COOLDOWN_MS * 2 ** (h.failures - 1));
    this.tokenLastCallTime.set(token, now + backoff - TOKEN_COOLDOWN_MS);

    if (!h.alerted && now - h.since >= SYNC_DOWN_ALERT_MS && this.notificationSender) {
      h.alerted = true;
      const account = accounts[0];
      if (!account) return;
      const lang = await this.languageOf(account.userId);
      const hours = Math.floor((now - h.since) / 3_600_000);
      try {
        await this.notificationSender(account.memberId || account.userId, t(lang, "mono_sync_down", { hours }));
      } catch (sendErr) {
        console.error("Failed to send the Monobank sync alert:", sendErr);
      }
    }
  }

  private async recordSuccess(token: string, accounts: MonobankAccount[]): Promise<void> {
    const h = this.health.get(token);
    if (!h) return;
    this.health.delete(token);
    console.log(`✅ Monobank sync restored (${accounts[0]?.accountName}) after ${h.failures} failed attempts`);
    const account = accounts[0];
    if (h.alerted && account && this.notificationSender) {
      const lang = await this.languageOf(account.userId);
      try {
        await this.notificationSender(account.memberId || account.userId, t(lang, "mono_sync_restored"));
      } catch (sendErr) {
        console.error("Failed to send the Monobank sync notice:", sendErr);
      }
    }
  }

  private groupByToken(accounts: MonobankAccount[]): Map<string, MonobankAccount[]> {
    const groups = new Map<string, MonobankAccount[]>();
    for (const acc of accounts) {
      // Token could not be decrypted (encryption key changed) — the card must be re-linked.
      if (!acc.token) continue;
      const list = groups.get(acc.token) || [];
      list.push(acc);
      groups.set(acc.token, list);
    }
    return groups;
  }

  /** Balances, credit limits, new cards and jars; re-registers the webhook if Monobank turned it off. */
  public async refreshClientInfo(token: string, accounts: MonobankAccount[]): Promise<void> {
    this.tokenLastCallTime.set(token, Date.now());
    this.lastClientInfoAt.set(token, Date.now());
    const info = await MonobankService.getClientInfo(token);
    const sample = accounts[0];
    const lang = await this.languageOf(sample.userId);
    await this.financeService.bank.upsertClientAccounts({
      householdId: sample.userId,
      memberId: sample.memberId || sample.userId,
      token,
      clientInfo: info,
      nameForType: (type) => accountTypeName(type, lang),
    });
    // An account Monobank no longer lists (closed, or moved to a new one in an account migration)
    // would fail every poll and hold back the token's other cards: stop counting and polling it.
    const listed = new Set([...(info.accounts || []).map((a) => a.id), ...(info.jars || []).map((j) => j.id)]);
    for (const account of accounts) {
      if (account.isJar || !account.isTracked || listed.has(account.accountId)) continue;
      await this.financeService.bank.setAccountTracked(account.id, account.userId, false);
      console.warn(`Monobank no longer lists "${account.accountName}": it is no longer counted or polled`);
    }
    await this.financeService.syncJarGoals(sample.userId);
    this.onDataChanged?.();

    if (this.webhookUrl) {
      if (info.webHookUrl === this.webhookUrl) {
        this.webhookActive.set(token, true);
      } else {
        try {
          await MonobankService.setWebhook(token, this.webhookUrl);
          this.webhookActive.set(token, true);
          console.log(`🔔 Monobank webhook registered for ${info.name || "a client"}`);
        } catch (err: any) {
          this.webhookActive.set(token, false);
          console.warn("Could not register the Monobank webhook:", err?.message || err);
        }
      }
    }
  }

  /**
   * Reads one statement window of a card and records its operations.
   * The cursor moves only after every operation was stored, so a crash never loses one.
   * Returns the number of new operations.
   */
  public async syncAccount(account: MonobankAccount, options: { notify: boolean }): Promise<number> {
    const now = Date.now();
    const nowSec = Math.floor(now / 1000);
    const isFirstSync = !account.lastSyncTime;

    let fromSec = isFirstSync ? nowSec - MAX_WINDOW_SECONDS + 3600 : account.lastSyncTime! - OVERLAP_SECONDS;
    const deep = !isFirstSync && now - (this.lastDeepSyncAt.get(account.id) || 0) >= DEEP_SYNC_INTERVAL_MS;
    if (deep) fromSec = Math.min(fromSec, nowSec - DEEP_SYNC_SECONDS);
    const window = this.windowLimit.get(account.id) ?? MAX_WINDOW_SECONDS;
    const toSec = Math.min(nowSec, fromSec + window);

    this.tokenLastCallTime.set(account.token, now);
    this.lastPolledAt.set(account.id, now);

    if (account.currencyCode !== UAH) await currencyRates.refresh();

    const items = await MonobankService.getStatement({
      token: account.token,
      accountId: account.accountId,
      fromSec,
      toSec,
    });

    const { created, complete } = await this.processItems(account, items, {
      notify: options.notify && !isFirstSync,
    });

    if (items.length >= STATEMENT_PAGE_LIMIT) {
      // The window held more than one page: read it again in smaller pieces
      this.windowLimit.set(account.id, Math.max(3600, Math.floor((toSec - fromSec) / 2)));
      return created;
    }
    this.windowLimit.delete(account.id);
    if (complete) {
      await this.financeService.updateMonobankAccountSync(account.id, toSec);
      if (deep) this.lastDeepSyncAt.set(account.id, now);
    }
    if (created > 0 && !isFirstSync && options.notify) {
      const silent = items.filter((i) => i.time < nowSec - NOTIFY_MAX_AGE_SECONDS).length;
      if (silent >= 3) {
        const lang = await this.languageOf(account.userId);
        await this.sendToMembers(account.userId, null, t(lang, "mono_catchup_summary", { count: silent }));
      }
    }
    return created;
  }

  /** Instant update from Monobank's webhook: `{ type: "StatementItem", data: { account, statementItem } }`. */
  public async handleWebhook(payload: unknown): Promise<void> {
    const body = payload as { type?: string; data?: { account?: string; statementItem?: MonobankStatementItem } };
    const accountId = body?.data?.account;
    const item = body?.data?.statementItem;
    if (body?.type !== "StatementItem" || !accountId || !item?.id) return;

    const accounts = (await this.financeService.getAllMonobankAccounts()).filter((a) => a.accountId === accountId);
    for (const account of accounts) {
      if (account.isJar || !account.isTracked) {
        await this.financeService.bank.updateBalance(account.id, item.balance, item.time);
        if (account.isJar) await this.financeService.syncJarGoals(account.userId);
        this.onDataChanged?.();
        continue;
      }
      if (account.currencyCode !== UAH) await currencyRates.refresh();
      await this.processItems(account, [item], { notify: true });
    }
  }

  private processItems(
    account: MonobankAccount,
    items: MonobankStatementItem[],
    options: { notify: boolean }
  ): Promise<{ created: number; complete: boolean }> {
    const run = this.processing.then(() => this.processItemsNow(account, items, options));
    this.processing = run.catch(() => {});
    return run;
  }

  private async processItemsNow(
    account: MonobankAccount,
    items: MonobankStatementItem[],
    options: { notify: boolean }
  ): Promise<{ created: number; complete: boolean }> {
    if (items.length === 0) return { created: 0, complete: true };
    const householdId = account.userId;
    const bank = this.financeService.bank;
    const context = await bank.getClassifierContext(householdId);
    const lang = await this.languageOf(householdId);
    const nowSec = Math.floor(Date.now() / 1000);

    let created = 0;
    let complete = true;
    const sorted = [...items].sort((a, b) => a.time - b.time);
    for (const item of sorted) {
      const result = await bank.recordOperation({
        householdId,
        account,
        item,
        context,
        defaultName: t(lang, "mono_default_purchase"),
      });
      if (!result) {
        complete = false; // currency rate unknown — retry on the next run
        continue;
      }
      if (!result.created) continue;
      created++;
      if (options.notify && item.time >= nowSec - NOTIFY_MAX_AGE_SECONDS) {
        await this.scheduleNotification(result);
      }
    }

    const newest = sorted[sorted.length - 1];
    await bank.updateBalance(account.id, newest.balance, newest.time);
    this.onDataChanged?.();
    return { created, complete };
  }

  private async scheduleNotification(result: RecordOperationResult): Promise<void> {
    const tx = result.tx;
    if (!tx || tx.kind === "transfer") return;
    const send = () =>
      this.notifyOperation(tx.id).catch((err) => console.error("Failed to send a card notification:", err));
    if (tx.kind === "expense" && tx.category === "transfers") {
      const timer = setTimeout(() => {
        this.pendingTimers.delete(timer);
        send();
      }, P2P_NOTIFY_DELAY_MS);
      this.pendingTimers.add(timer);
      return;
    }
    await send();
  }

  /** Sends the message about one stored operation to the household members who want it. */
  public async notifyOperation(txId: number): Promise<void> {
    if (!this.notificationSender || !this.operationMessage) return;
    const tx = await this.financeService.getTransaction(txId);
    if (!tx || tx.kind === "transfer") return;

    const householdId = tx.userId;
    const profile = await this.financeService.getProfile(householdId);
    const lang = (profile?.language as SupportedLanguage) || "en";
    const currency = profile?.currency || "UAH";
    const members = await this.financeService.household.getMembers(householdId);
    const payerName = members.length > 1 ? (members.find((m) => m.userId === tx.memberId)?.displayName ?? null) : null;
    const obligations = await this.financeService.getFixedObligations(householdId);
    const obligationName = tx.obligationId ? obligations.find((o) => o.id === tx.obligationId)?.name : null;
    const spending = tx.kind === "expense" || tx.kind === "cash_withdrawal" || tx.kind === "refund";
    const telemetry = spending ? await this.financeService.getFinancialTelemetry(householdId) : null;
    const categoryLimit =
      spending && !tx.obligationId ? await categoryLimitState(this.financeService, householdId, tx.category) : null;

    const { message, extra } = this.operationMessage({
      tx,
      lang,
      currency,
      memberName: payerName,
      telemetry,
      obligationName: obligationName ?? null,
      hasObligations: obligations.length > 0,
      categoryLimit,
    });
    await this.sendToMembers(householdId, tx, message, extra);
  }

  /** The payer always; the partner according to their "partner alerts" setting. */
  private async sendToMembers(
    householdId: string,
    tx: Transaction | null,
    message: string,
    extra?: Extra
  ): Promise<void> {
    if (!this.notificationSender) return;
    const members = await this.financeService.household.getMembers(householdId);
    for (const member of members) {
      if (isLocalMember(member.userId)) continue;
      const isPayer = !tx?.memberId || tx.memberId === member.userId;
      let wants = isPayer;
      if (!isPayer && tx) {
        if (member.partnerAlerts === "all") wants = tx.kind !== "savings";
        else if (member.partnerAlerts === "large") {
          wants =
            (tx.kind === "expense" || tx.kind === "cash_withdrawal") && tx.amount >= LARGE_PAYMENT_CENTS
              ? true
              : tx.kind === "income" && tx.isSalary;
        }
      }
      if (!wants) continue;
      try {
        await this.notificationSender(member.userId, message, extra);
      } catch (err) {
        console.error(`Failed to send Monobank notification to user ${member.userId}:`, err);
      }
    }
  }

  private async languageOf(householdId: string): Promise<SupportedLanguage> {
    const profile = await this.financeService.getProfile(householdId);
    return (profile?.language as SupportedLanguage) || "en";
  }

  /**
   * "Sync now" button: one request per token right away (Monobank's limit),
   * the remaining cards follow within a minute.
   */
  public async manualSyncUser(householdId: string): Promise<{
    success: boolean;
    count: number;
    waitSeconds?: number;
    error?: string;
  }> {
    const accounts = (await this.financeService.getMonobankAccounts(householdId)).filter(
      (a) => a.token && !a.isJar && a.isTracked
    );
    if (accounts.length === 0) {
      return { success: true, count: 0 };
    }

    const now = Date.now();
    const byToken = this.groupByToken(accounts);
    let minWaitMs = 0;
    for (const token of byToken.keys()) {
      const elapsed = now - (this.tokenLastCallTime.get(token) || 0);
      if (elapsed < TOKEN_COOLDOWN_MS) {
        minWaitMs = Math.max(minWaitMs, TOKEN_COOLDOWN_MS - elapsed);
      }
    }
    if (minWaitMs > 0) {
      return { success: false, count: 0, waitSeconds: Math.min(60, Math.ceil(minWaitMs / 1000)) };
    }

    let totalImported = 0;
    for (const tokenAccounts of byToken.values()) {
      const target = [...tokenAccounts].sort(
        (a, b) => (this.lastPolledAt.get(a.id) || 0) - (this.lastPolledAt.get(b.id) || 0)
      )[0];
      // The other cards of this token are polled by the next ticks
      for (const acc of tokenAccounts) this.lastPolledAt.set(acc.id, 0);
      try {
        totalImported += await this.syncAccount(target, { notify: false });
      } catch (err: any) {
        if (err?.message === "RATE_LIMIT") {
          return { success: false, count: totalImported, waitSeconds: 60 };
        }
      }
    }
    return { success: true, count: totalImported };
  }
}

const ACCOUNT_TYPE_KEYS: Record<string, keyof TranslationDictionary> = {
  black: "mono_type_black",
  white: "mono_type_white",
  platinum: "mono_type_platinum",
  iron: "mono_type_iron",
  fop: "mono_type_fop",
  yellow: "mono_type_yellow",
  eAid: "mono_type_eaid",
};

export function accountTypeName(type: string, lang: SupportedLanguage): string {
  const key = ACCOUNT_TYPE_KEYS[type];
  return key ? t(lang, key) : t(lang, "mono_card_default_name");
}
