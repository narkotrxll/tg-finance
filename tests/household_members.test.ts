import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { isLocalMember } from "@bublik/core/engine/household.js";
import { memberLimitState, spendingByMember } from "@bublik/core/engine/reports.js";
import { FinanceService } from "@bublik/core/engine/service.js";

const OWNER = "100";
const PARTNER = "200";
const NOW = new Date(2026, 9, 20, 12, 0, 0);

describe("Household members managed from the desktop app", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;

  async function spend(memberId: string | undefined, amountCents: number) {
    const tx = await fs.createPendingTransaction({ userId: OWNER, memberId, amountCents, itemName: "Кава" });
    await fs.approveTransaction(tx.id);
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    fs = new FinanceService(drizzle(sqlite, { schema }));
    await fs.setIncome({ userId: OWNER, monthlyIncomeCents: 3_000_000, paydayDayOfMonth: 5, language: "ru" });
  });

  afterEach(() => {
    sqlite.close();
    vi.useRealTimers();
  });

  it("adds a member by name who is never messaged", async () => {
    const id = await fs.household.addLocalMember(OWNER, "Аня");
    expect(isLocalMember(id)).toBe(true);
    const members = await fs.household.getMembers(OWNER);
    expect(members.map((m) => [m.role, m.displayName])).toEqual([
      ["owner", null],
      ["member", "Аня"],
    ]);
    expect(await fs.household.getMemberIds(OWNER)).toEqual([OWNER]);
    expect(await fs.household.removeMember(OWNER, id)).toBe(true);
    expect(await fs.household.getMembers(OWNER)).toHaveLength(1);
  });

  it("renames the owner, who has no row of their own yet", async () => {
    expect(await fs.household.renameMember(OWNER, OWNER, "Саша")).toBe(true);
    expect((await fs.household.getMembers(OWNER))[0]?.displayName).toBe("Саша");
    expect(await fs.household.renameMember(OWNER, "999", "Чужий")).toBe(false);
  });

  it("measures a member's spending this period against their own limit", async () => {
    const code = await fs.household.createInvite(OWNER, OWNER, "Саша");
    await fs.household.acceptInvite(code, PARTNER, "Маша");
    expect(await fs.household.setSpendingLimit(OWNER, PARTNER, 500_000)).toBe(true);
    await spend(PARTNER, 120_000);
    await spend(PARTNER, 30_000);
    await spend(undefined, 70_000);

    expect(await memberLimitState(fs, OWNER, PARTNER, NOW)).toEqual({ name: "Маша", spent: 150_000, limit: 500_000 });
    expect(await memberLimitState(fs, OWNER, OWNER, NOW)).toBeNull();

    const from = await fs.getBudgetPeriodStart(OWNER, NOW);
    const totals = spendingByMember(await fs.getTransactionsBetween(OWNER, from!, NOW), OWNER);
    expect(totals.get(PARTNER)).toEqual({ spent: 150_000, count: 2 });
    expect(totals.get(OWNER)).toEqual({ spent: 70_000, count: 1 });

    await fs.household.setSpendingLimit(OWNER, PARTNER, null);
    expect((await fs.household.getMembers(OWNER)).find((m) => m.userId === PARTNER)?.spendingLimit).toBeNull();
  });

  it("works with the household's budget, not a joined partner's old profile", async () => {
    await fs.setIncome({ userId: PARTNER, monthlyIncomeCents: 1_000_000, paydayDayOfMonth: 1, language: "ru" });
    // The partner's profile comes first, as when they used the bot before the owner did.
    sqlite.exec(`UPDATE financial_profile SET rowid = 0 WHERE user_id = '${PARTNER}'`);
    expect((await fs.getAllProfiles())[0]?.userId).toBe(PARTNER);
    const code = await fs.household.createInvite(OWNER, OWNER, "Саша");
    await fs.household.acceptInvite(code, PARTNER, "Маша");
    expect((await fs.getBudgetProfile())?.userId).toBe(OWNER);
  });
});
