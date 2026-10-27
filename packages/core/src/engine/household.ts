// Family access: one shared budget for several Telegram accounts.
// The household ID is the owner's Telegram ID; members are linked to it by an invite link.
import { randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { DatabaseInstance } from "../db/types.js";
import {
  financialProfile,
  householdInvites,
  householdMembers,
  monobankAccounts,
  transactions,
  HouseholdMember,
} from "../db/schema.js";

export const INVITE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Members added by name in the desktop app, without a Telegram account (a partner who pays in
 * cash, a child). They are never messaged.
 */
const LOCAL_MEMBER_PREFIX = "local:";
export const isLocalMember = (userId: string) => userId.startsWith(LOCAL_MEMBER_PREFIX);

export type JoinResult =
  | { ok: true; householdId: string }
  | { ok: false; reason: "invalid" | "expired" | "used" | "own" | "owner_with_members" };

export interface MemberInfo {
  userId: string;
  role: "owner" | "member";
  displayName: string | null;
  partnerAlerts: "all" | "large" | "off";
  /** What the member may spend between paydays, in cents; null when there is no limit. */
  spendingLimit: number | null;
}

export class HouseholdService {
  constructor(private db: DatabaseInstance) {}

  /** The budget a Telegram user works with: their household, or their own when they have none. */
  public async resolveHouseholdId(userId: string): Promise<string> {
    const rows = await this.db
      .select({ householdId: householdMembers.householdId })
      .from(householdMembers)
      .where(eq(householdMembers.userId, userId))
      .limit(1);
    return rows[0]?.householdId ?? userId;
  }

  public async isMemberOfAnyHousehold(userId: string): Promise<boolean> {
    const rows = await this.db
      .select({ userId: householdMembers.userId })
      .from(householdMembers)
      .where(eq(householdMembers.userId, userId))
      .limit(1);
    return rows.length > 0;
  }

  /** Everyone who shares the budget, owner first. A solo user is a household of one. */
  public async getMembers(householdId: string): Promise<MemberInfo[]> {
    const rows = await this.db.select().from(householdMembers).where(eq(householdMembers.householdId, householdId));
    const members: MemberInfo[] = rows.map((r: HouseholdMember) => ({
      userId: r.userId,
      role: r.role,
      displayName: r.displayName,
      partnerAlerts: r.partnerAlerts,
      spendingLimit: r.spendingLimit ?? null,
    }));
    if (!members.some((m) => m.userId === householdId)) {
      members.push({
        userId: householdId,
        role: "owner",
        displayName: null,
        partnerAlerts: "large",
        spendingLimit: null,
      });
    }
    return members.sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
  }

  /** The Telegram accounts of the household, to message: members added by name are left out. */
  public async getMemberIds(householdId: string): Promise<string[]> {
    return (await this.getMembers(householdId)).map((m) => m.userId).filter((id) => !isLocalMember(id));
  }

  /** Names shown next to transactions ("Anna", "Max"). */
  public async getMemberNames(householdId: string): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (const m of await this.getMembers(householdId)) {
      if (m.displayName) names.set(m.userId, m.displayName);
    }
    return names;
  }

  /** Keeps the owner's row (and their name) in household_members once the household has a partner. */
  private async ensureOwnerRow(householdId: string, displayName?: string | null): Promise<void> {
    await this.db
      .insert(householdMembers)
      .values({
        userId: householdId,
        householdId,
        role: "owner",
        displayName: displayName ?? null,
        joinedAt: new Date(),
      })
      .onConflictDoNothing();
    if (displayName) {
      await this.updateDisplayName(householdId, displayName);
    }
  }

  public async updateDisplayName(userId: string, displayName: string): Promise<void> {
    await this.db
      .update(householdMembers)
      .set({ displayName: displayName.slice(0, 64) })
      .where(eq(householdMembers.userId, userId));
  }

  public async setPartnerAlerts(userId: string, mode: "all" | "large" | "off"): Promise<void> {
    const householdId = await this.resolveHouseholdId(userId);
    await this.ensureOwnerRow(householdId);
    await this.db.update(householdMembers).set({ partnerAlerts: mode }).where(eq(householdMembers.userId, userId));
  }

  /** A member without a Telegram account, named in the desktop app. Returns their id. */
  public async addLocalMember(householdId: string, displayName: string): Promise<string> {
    await this.ensureOwnerRow(householdId);
    const userId = `${LOCAL_MEMBER_PREFIX}${randomBytes(6).toString("base64url")}`;
    await this.db.insert(householdMembers).values({
      userId,
      householdId,
      role: "member",
      displayName: displayName.slice(0, 64),
      partnerAlerts: "off",
      joinedAt: new Date(),
    });
    return userId;
  }

  /** Renames anyone in the household, the owner included (who may have no row yet). */
  public async renameMember(householdId: string, memberId: string, displayName: string): Promise<boolean> {
    if (memberId === householdId) {
      await this.ensureOwnerRow(householdId, displayName);
      return true;
    }
    const updated = await this.db
      .update(householdMembers)
      .set({ displayName: displayName.slice(0, 64) })
      .where(and(eq(householdMembers.userId, memberId), eq(householdMembers.householdId, householdId)))
      .returning();
    return updated.length > 0;
  }

  /** null or 0 removes the limit. */
  public async setSpendingLimit(householdId: string, memberId: string, amountCents: number | null): Promise<boolean> {
    if (memberId === householdId) await this.ensureOwnerRow(householdId);
    const updated = await this.db
      .update(householdMembers)
      .set({ spendingLimit: amountCents && amountCents > 0 ? amountCents : null })
      .where(and(eq(householdMembers.userId, memberId), eq(householdMembers.householdId, householdId)))
      .returning();
    return updated.length > 0;
  }

  public async createInvite(householdId: string, createdBy: string, ownerName?: string | null): Promise<string> {
    await this.ensureOwnerRow(householdId, ownerName);
    const code = randomBytes(9).toString("base64url");
    await this.db.insert(householdInvites).values({
      code,
      householdId,
      createdBy,
      expiresAt: Date.now() + INVITE_TTL_MS,
    });
    return code;
  }

  /** Checks an invite code without using it (the access gate lets its holder reach /start). */
  public async isInviteUsable(code: string): Promise<boolean> {
    const rows = await this.db
      .select()
      .from(householdInvites)
      .where(and(eq(householdInvites.code, code), isNull(householdInvites.usedBy)))
      .limit(1);
    return rows.length > 0 && rows[0].expiresAt > Date.now();
  }

  /**
   * Joins the household behind the code. Cards and transactions the new member already had
   * in their own budget move into the shared one, so nothing has to be linked twice.
   */
  public async acceptInvite(code: string, userId: string, displayName?: string | null): Promise<JoinResult> {
    const rows = await this.db.select().from(householdInvites).where(eq(householdInvites.code, code)).limit(1);
    const invite = rows[0];
    if (!invite) return { ok: false, reason: "invalid" };
    if (invite.usedBy) return { ok: false, reason: invite.usedBy === userId ? "own" : "used" };
    if (invite.expiresAt < Date.now()) return { ok: false, reason: "expired" };
    if (invite.householdId === userId) return { ok: false, reason: "own" };

    // Someone who already shares their own budget with a partner cannot silently leave them
    const ownMembers = await this.db.select().from(householdMembers).where(eq(householdMembers.householdId, userId));
    if (ownMembers.some((m) => m.userId !== userId)) {
      return { ok: false, reason: "owner_with_members" };
    }

    const householdId = invite.householdId;
    this.db.transaction((tx) => {
      tx.update(householdInvites)
        .set({ usedBy: userId, usedAt: Date.now() })
        .where(eq(householdInvites.code, code))
        .run();
      tx.delete(householdMembers).where(eq(householdMembers.userId, userId)).run();
      tx.insert(householdMembers)
        .values({ userId, householdId, role: "member", displayName: displayName ?? null, joinedAt: new Date() })
        .run();
      tx.update(monobankAccounts).set({ userId: householdId }).where(eq(monobankAccounts.userId, userId)).run();
      tx.update(transactions).set({ userId: householdId }).where(eq(transactions.userId, userId)).run();
    });
    return { ok: true, householdId };
  }

  /**
   * Removes a member (the owner removing a partner, or a member leaving).
   * Their linked cards stop feeding the shared budget; history stays.
   */
  public async removeMember(householdId: string, memberId: string): Promise<boolean> {
    if (memberId === householdId) return false;
    const deleted = await this.db
      .delete(householdMembers)
      .where(and(eq(householdMembers.userId, memberId), eq(householdMembers.householdId, householdId)))
      .returning();
    if (deleted.length === 0) return false;
    await this.db
      .delete(monobankAccounts)
      .where(and(eq(monobankAccounts.userId, householdId), eq(monobankAccounts.memberId, memberId)));
    return true;
  }

  /** Profiles of users who have joined someone else's household are not budgets of their own. */
  public async isActiveBudget(profileUserId: string): Promise<boolean> {
    return (await this.resolveHouseholdId(profileUserId)) === profileUserId;
  }

  public async hasProfile(householdId: string): Promise<boolean> {
    const rows = await this.db
      .select({ userId: financialProfile.userId })
      .from(financialProfile)
      .where(eq(financialProfile.userId, householdId))
      .limit(1);
    return rows.length > 0;
  }
}
