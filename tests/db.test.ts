import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";

describe("Database Ledger & FinanceService (In-Memory SQLite)", () => {
  let sqlite: Database.Database;
  let db: ReturnType<typeof drizzle>;
  let financeService: FinanceService;

  beforeEach(() => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    db = drizzle(sqlite, { schema });
    financeService = new FinanceService(db as any);
  });

  afterEach(() => {
    sqlite.close();
  });

  it("should create and update financial profile", async () => {
    const userId = "user_123";
    const profile = await financeService.setIncome({
      userId,
      monthlyIncomeCents: 4500000, // 45 000 UAH
      paydayDayOfMonth: 5,
      currency: "UAH",
    });

    expect(profile.userId).toBe(userId);
    expect(profile.monthlyIncome).toBe(4500000);
    expect(profile.paydayDayOfMonth).toBe(5);

    // Update income with floating payday
    const updated = await financeService.setIncome({
      userId,
      monthlyIncomeCents: 5000000,
      paydayDayOfMonth: 0,
    });
    expect(updated.monthlyIncome).toBe(5000000);
    expect(updated.paydayDayOfMonth).toBe(0);

    const telemetry = await financeService.getFinancialTelemetry(userId);
    expect(telemetry?.isFloatingPayday).toBe(true);
  });

  it("should add, list, and remove fixed obligations", async () => {
    const userId = "user_123";
    await financeService.setIncome({
      userId,
      monthlyIncomeCents: 4500000,
      paydayDayOfMonth: 5,
    });

    const rent = await financeService.addFixedObligation({
      userId,
      name: "Rent",
      amountCents: 1500000,
      category: "housing",
      dueDayOfMonth: 1,
    });

    await financeService.addFixedObligation({
      userId,
      name: "Credit Card Minimum",
      amountCents: 300000,
      category: "debt",
      dueDayOfMonth: 15,
    });

    const list = await financeService.getFixedObligations(userId);
    expect(list.length).toBe(2);
    expect(list.find((o) => o.category === "debt")?.amount).toBe(300000);

    // Remove rent
    const removed = await financeService.removeFixedObligation(rent.id, userId);
    expect(removed).toBe(true);

    const listAfter = await financeService.getFixedObligations(userId);
    expect(listAfter.length).toBe(1);
    expect(listAfter[0].name).toBe("Credit Card Minimum");
  });

  it("should calculate correct financial telemetry and daily budget", async () => {
    const userId = "user_123";
    await financeService.setIncome({
      userId,
      monthlyIncomeCents: 3000000, // 30 000 UAH
      paydayDayOfMonth: 20,
    });

    await financeService.addFixedObligation({
      userId,
      name: "Rent",
      amountCents: 1000000, // 10 000 UAH
      category: "housing",
    });

    await financeService.addFixedObligation({
      userId,
      name: "Loan",
      amountCents: 200000, // 2 000 UAH
      category: "debt",
    });

    // Free disposable = 30000 - 10000 - 2000 = 18 000 UAH (1800000 cents)
    const telemetry = await financeService.getFinancialTelemetry(userId);
    expect(telemetry).not.toBeNull();
    expect(telemetry?.freeDisposableIncome).toBe(1800000);
    expect(telemetry?.totalFixedObligations).toBe(1200000);
    expect(telemetry?.totalDebtMinimums).toBe(200000);
    expect(telemetry?.dailySafeToSpend).toBeGreaterThan(0);
  });

  it("should handle Flow 1: Approve Spend and deduct from today's budget", async () => {
    const userId = "user_123";
    await financeService.setIncome({
      userId,
      monthlyIncomeCents: 3000000,
      paydayDayOfMonth: 20,
    });

    // Create pending transaction
    const tx = await financeService.createPendingTransaction({
      userId,
      amountCents: 15000, // 150 UAH
      itemName: "Lunch",
      category: "fun_food",
    });

    expect(tx.status).toBe("pending_approval");

    // Approve
    const approved = await financeService.approveTransaction(tx.id);
    expect(approved?.status).toBe("approved_spent");

    // Verify daily budget spent amount
    const telemetry = await financeService.getFinancialTelemetry(userId);
    expect(telemetry?.todaySpent).toBe(15000);
  });

  it("should handle Flow 1 & 2: Cancel and record to saved_capital virtual piggy bank", async () => {
    const userId = "user_123";
    await financeService.setIncome({
      userId,
      monthlyIncomeCents: 3000000,
      paydayDayOfMonth: 20,
    });

    // Create pending transaction for impulse
    const tx = await financeService.createPendingTransaction({
      userId,
      amountCents: 250000, // 2 500 UAH
      itemName: "Impulse Sneakers",
      category: "clothes",
    });

    // Cancel and save
    const cancelled = await financeService.cancelTransactionAndSave(tx.id);
    expect(cancelled?.status).toBe("cancelled_saved");

    // Verify saved capital
    const telemetry = await financeService.getFinancialTelemetry(userId);
    expect(telemetry?.totalSavedCapital).toBe(250000);
    // Today's spent amount must be 0
    expect(telemetry?.todaySpent).toBe(0);
  });

  it("should handle Flow 2: Override impulse transaction with penalty flag", async () => {
    const userId = "user_123";
    await financeService.setIncome({
      userId,
      monthlyIncomeCents: 3000000,
      paydayDayOfMonth: 20,
    });

    const tx = await financeService.createPendingTransaction({
      userId,
      amountCents: 500000, // 5 000 UAH
      itemName: "Gaming Headset",
      category: "electronics",
    });

    // Override
    const overridden = await financeService.overrideImpulseTransaction(tx.id);
    expect(overridden?.status).toBe("forced_override");
    expect(overridden?.isImpulseOverride).toBe(true);

    const telemetry = await financeService.getFinancialTelemetry(userId);
    expect(telemetry?.todaySpent).toBe(500000);
  });

  it("should handle user authorization gating", async () => {
    const userId = "user_secret";
    // Initially not authorized
    expect(await financeService.isUserAuthorized(userId)).toBe(false);

    // Authorize
    await financeService.authorizeUser(userId);
    expect(await financeService.isUserAuthorized(userId)).toBe(true);

    // Idempotent authorization
    await financeService.authorizeUser(userId);
    expect(await financeService.isUserAuthorized(userId)).toBe(true);
  });
});
