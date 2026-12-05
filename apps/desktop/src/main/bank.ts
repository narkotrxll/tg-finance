/**
 * Monobank cards of the budget: linking by personal token, the list, removing, "sync now".
 *
 * The app links and syncs cards with either database. With the bot's database both programs
 * could poll Monobank, so they share it through a lease in the database: the bot syncs (and
 * sends its Telegram messages) whenever it runs, and the app takes over while it is stopped.
 * Tokens are encrypted with the key next to the database, the one the bot uses too.
 */
import type { MonobankAccount } from "@bublik/core/db/schema.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { SupportedLanguage } from "@bublik/core/i18n/translations.js";
import { MonobankService } from "@bublik/core/services/monobank.js";
import { accountTypeName, SYNC_LEASE_TTL_MS, type MonobankSync } from "@bublik/core/services/monobank_sync.js";
import type { BankAccount, BankState, Language } from "@shared/domain";
import { AppException } from "@shared/errors";
import { DESKTOP_HOUSEHOLD } from "./setup";

const CURRENCY_LETTERS: Record<number, string> = { 980: "UAH", 840: "USD", 978: "EUR", 985: "PLN", 826: "GBP" };

/** ISO 4217 letters for Monobank's numeric code, or the code itself when it is not a known one. */
export const currencyLetters = (code: number): string => CURRENCY_LETTERS[code] ?? String(code);

export interface BankContext {
  finance: FinanceService;
  /** The app's scheduler; null in demo mode. */
  sync: MonobankSync | null;
  /** The bot's database is open, so the bot may be the one syncing the cards. */
  sharedWithBot: boolean;
}

/** The bot synced the cards within the last minute and a half, so it is the one running. */
async function syncedByBot(context: BankContext, now = Date.now()): Promise<boolean> {
  if (!context.sharedWithBot) return false;
  const lease = await context.finance.getSyncLease();
  return lease?.holder === "bot" && now - lease.renewedAt.getTime() < SYNC_LEASE_TTL_MS;
}

/** The household whose cards the app shows: the budget's, or the app's own before any budget exists. */
async function householdOf(finance: FinanceService): Promise<string | null> {
  const profile = await finance.getBudgetProfile();
  return profile?.userId ?? null;
}

export function toBankAccount(account: MonobankAccount): BankAccount {
  const balance = account.balance === null ? null : account.balance - account.creditLimit;
  return {
    id: account.id,
    name: account.accountName,
    last4: account.maskedPan ? account.maskedPan.slice(-4) : null,
    currency: currencyLetters(account.currencyCode),
    balance,
    creditLimit: account.creditLimit,
    isJar: account.isJar,
    isTracked: account.isTracked,
    updatedAt: account.balanceUpdatedAt ? new Date(account.balanceUpdatedAt * 1000).toISOString() : null,
    memberId: account.memberId ?? account.userId,
  };
}

export async function bankState(context: BankContext): Promise<BankState> {
  const household = await householdOf(context.finance);
  const accounts = household ? await context.finance.getMonobankAccounts(household) : [];
  // Cards first, then jars; within each, as Monobank listed them.
  const sorted = [...accounts].sort((a, b) => Number(a.isJar) - Number(b.isJar) || a.id - b.id);
  return {
    accounts: sorted.map(toBankAccount),
    sharedWithBot: context.sharedWithBot,
    syncedByBot: await syncedByBot(context),
  };
}

/**
 * Checks the token with Monobank and links every card and jar of that client.
 * Without a budget yet, this creates one that follows the real card balance.
 */
export async function connectMonobank(
  context: BankContext,
  token: string,
  language: Language,
  memberId?: string
): Promise<number> {
  const { finance } = context;
  const lang: SupportedLanguage = language;

  let info;
  try {
    info = await MonobankService.getClientInfo(token);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "INVALID_TOKEN") throw new AppException("invalidToken", "Monobank did not accept the token.");
    if (message === "RATE_LIMIT") throw new AppException("rateLimited", "Monobank allows one request a minute.");
    throw new AppException("bankUnavailable", `Monobank did not answer: ${message}`);
  } finally {
    // Even a failed request counts against the token's minute.
    context.sync?.noteTokenCall(token);
  }
  if (!info.accounts || info.accounts.length === 0) {
    throw new AppException("invalidToken", "Monobank returned no accounts for this token.");
  }

  const household = (await householdOf(finance)) ?? DESKTOP_HOUSEHOLD;
  const owner = memberId ? await memberOf(finance, household, memberId) : household;
  await finance.ensureProfile(household, lang);
  const before = (await finance.getMonobankAccounts(household)).length;
  await finance.bank.upsertClientAccounts({
    householdId: household,
    memberId: owner,
    token,
    clientInfo: info,
    nameForType: (type) => accountTypeName(type, lang),
  });
  await finance.syncJarGoals(household);
  return (await finance.getMonobankAccounts(household)).length - before;
}

export async function removeBankAccount(context: BankContext, id: number): Promise<void> {
  const household = await householdOf(context.finance);
  if (!household || !(await context.finance.removeMonobankAccount(id, household))) {
    throw new AppException("notFound", "There is no such card.");
  }
}

/** An untracked account (a business card, a currency account) stays linked but does not count. */
export async function setAccountTracked(context: BankContext, id: number, tracked: boolean): Promise<void> {
  const household = await householdOf(context.finance);
  if (!household || !(await context.finance.bank.setAccountTracked(id, household, tracked))) {
    throw new AppException("notFound", "There is no such card.");
  }
}

/** A household member of this budget, or an error: cards and payments belong only to them. */
async function memberOf(finance: FinanceService, household: string, memberId: string): Promise<string> {
  if (memberId === household) return memberId;
  const members = await finance.household.getMembers(household);
  if (!members.some((m) => m.userId === memberId)) throw new AppException("notFound", "There is no such member.");
  return memberId;
}

/**
 * Whose card it is. A partner's card linked from here (or before family access existed) was the
 * owner's; moving it moves its past operations too, so each person's spending is their own.
 */
export async function setAccountOwner(context: BankContext, id: number, memberId: string): Promise<number> {
  const household = await householdOf(context.finance);
  if (!household) throw new AppException("notFound", "There is no such card.");
  const moved = await context.finance.bank.setAccountMember(
    id,
    household,
    await memberOf(context.finance, household, memberId)
  );
  if (moved < 0) throw new AppException("notFound", "There is no such card.");
  return moved;
}

export async function syncNow(context: BankContext): Promise<{ imported: number; waitSeconds: number | null }> {
  // A request from here would use up the bot's minute and keep its Telegram message from going out.
  if (await syncedByBot(context)) {
    throw new AppException("bankSyncedByBot", "The bot is syncing the cards right now.");
  }
  const household = await householdOf(context.finance);
  if (!household || !context.sync) return { imported: 0, waitSeconds: null };
  const result = await context.sync.manualSyncUser(household);
  return { imported: result.count, waitSeconds: result.success ? null : (result.waitSeconds ?? 60) };
}
