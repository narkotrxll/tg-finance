/**
 * The Family screen: who shares the budget, what each of them spent this period and their own
 * limits. Partners with Telegram join by an invite to the bot, as in the bot's "Family" menu;
 * anyone else (a partner who pays in cash, a child) is added by name.
 */
import { INVITE_TTL_MS, isLocalMember } from "@bublik/core/engine/household.js";
import { spendingByMember } from "@bublik/core/engine/reports.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { Family, Invite, PartnerAlerts } from "@shared/domain";
import { AppException } from "@shared/errors";

async function household(finance: FinanceService): Promise<string> {
  const profile = await finance.getBudgetProfile();
  if (!profile) throw new AppException("noBudget", "There is no budget yet.");
  return profile.userId;
}

async function assertMember(finance: FinanceService, householdId: string, id: string): Promise<void> {
  const members = await finance.household.getMembers(householdId);
  if (!members.some((m) => m.userId === id)) throw new AppException("notFound", "No such family member.");
}

export async function getFamily(
  finance: FinanceService,
  botDatabase: boolean,
  now = new Date()
): Promise<Family | null> {
  const profile = await finance.getBudgetProfile();
  if (!profile) return null;
  const householdId = profile.userId;
  const from = (await finance.getBudgetPeriodStart(householdId, now)) ?? now;
  const telemetry = await finance.getFinancialTelemetry(householdId, now);
  const totals = spendingByMember(await finance.getTransactionsBetween(householdId, from, now), householdId);
  const accounts = (await finance.getMonobankAccounts(householdId)).filter((a) => !a.isJar);
  const members = (await finance.household.getMembers(householdId)).map((m) => ({
    id: m.userId,
    name: m.displayName,
    owner: m.role === "owner",
    local: isLocalMember(m.userId),
    alerts: m.partnerAlerts,
    spent: totals.get(m.userId)?.spent ?? 0,
    count: totals.get(m.userId)?.count ?? 0,
    limit: m.spendingLimit,
    cards: accounts.filter((a) => (a.memberId || householdId) === m.userId).map((a) => a.accountName),
  }));
  return {
    botDatabase,
    from: from.toISOString(),
    to: (telemetry?.nextPayday ?? now).toISOString(),
    total: members.reduce((sum, m) => sum + m.spent, 0),
    members,
  };
}

export async function addMember(finance: FinanceService, name: string): Promise<string> {
  return finance.household.addLocalMember(await household(finance), name);
}

export async function renameMember(finance: FinanceService, id: string, name: string): Promise<void> {
  if (!(await finance.household.renameMember(await household(finance), id, name))) {
    throw new AppException("notFound", "No such family member.");
  }
}

export async function setMemberLimit(finance: FinanceService, id: string, amountCents: number | null): Promise<void> {
  if (!(await finance.household.setSpendingLimit(await household(finance), id, amountCents))) {
    throw new AppException("notFound", "No such family member.");
  }
}

/** Telegram messages about the partner's card payments; members added by name get none. */
export async function setMemberAlerts(finance: FinanceService, id: string, alerts: PartnerAlerts): Promise<void> {
  const householdId = await household(finance);
  await assertMember(finance, householdId, id);
  if (isLocalMember(id)) throw new AppException("invalidInput", "This member has no Telegram account.");
  await finance.household.setPartnerAlerts(id, alerts);
}

/** The owner stays; a removed member's cards stop feeding the budget, their history stays. */
export async function removeMember(finance: FinanceService, id: string): Promise<void> {
  const householdId = await household(finance);
  if (id === householdId) throw new AppException("invalidInput", "The owner cannot be removed.");
  if (!(await finance.household.removeMember(householdId, id))) {
    throw new AppException("notFound", "No such family member.");
  }
}

/** A code for the bot, valid for a day: the partner sends the command to the bot to join. */
export async function createInvite(finance: FinanceService, botDatabase: boolean): Promise<Invite> {
  if (!botDatabase) throw new AppException("needsBotDatabase", "Partners join through the Telegram bot.");
  const householdId = await household(finance);
  const owner = (await finance.household.getMembers(householdId)).find((m) => m.userId === householdId);
  const code = await finance.household.createInvite(householdId, householdId, owner?.displayName);
  return {
    code,
    command: `/start join_${code}`,
    expiresAt: new Date(Date.now() + INVITE_TTL_MS).toISOString(),
  };
}
