import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { CooldownManager } from "../src/scheduler/cooldown.js";

describe("CooldownManager: 15-Minute Anti-Impulse Barrier Queue", () => {
  let sqlite: Database.Database;
  let db: ReturnType<typeof drizzle>;
  let financeService: FinanceService;
  let cooldownManager: CooldownManager;

  beforeEach(async () => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    db = drizzle(sqlite, { schema });
    financeService = new FinanceService(db as any);
    cooldownManager = new CooldownManager(db as any, 15);

    await financeService.setIncome({
      userId: "user_cool",
      monthlyIncomeCents: 3000000,
      paydayDayOfMonth: 10,
    });
  });

  afterEach(() => {
    cooldownManager.stop();
    sqlite.close();
  });

  it("should schedule a cool-down barrier in the database", async () => {
    const tx = await financeService.createPendingTransaction({
      userId: "user_cool",
      amountCents: 200000,
      itemName: "Drone",
    });

    const cooldown = await cooldownManager.scheduleCooldown({
      transactionId: tx.id,
      userId: "user_cool",
      chatId: "chat_cool",
      overrideMinutes: 15,
    });

    expect(cooldown.transactionId).toBe(tx.id);
    expect(cooldown.status).toBe("pending");
    expect(cooldown.triggerAt).toBeGreaterThan(Date.now());
  });

  it("should trigger handler when cool-down period expires", async () => {
    const tx = await financeService.createPendingTransaction({
      userId: "user_cool",
      amountCents: 200000,
      itemName: "Drone",
    });

    // Schedule an already-due cooldown (negative minutes for test)
    await cooldownManager.scheduleCooldown({
      transactionId: tx.id,
      userId: "user_cool",
      chatId: "chat_cool",
      overrideMinutes: -1, // Expired immediately
    });

    const mockHandler = vi.fn().mockResolvedValue(undefined);
    cooldownManager.setHandler(mockHandler);

    const processed = await cooldownManager.processDueCooldowns();
    expect(processed).toBe(1);
    expect(mockHandler).toHaveBeenCalledTimes(1);
    expect(mockHandler).toHaveBeenCalledWith(
      expect.objectContaining({
        transactionId: tx.id,
        chatId: "chat_cool",
      })
    );
  });

  it("should NOT trigger handler if transaction was already cancelled by user", async () => {
    const tx = await financeService.createPendingTransaction({
      userId: "user_cool",
      amountCents: 200000,
      itemName: "Drone",
    });

    await cooldownManager.scheduleCooldown({
      transactionId: tx.id,
      userId: "user_cool",
      chatId: "chat_cool",
      overrideMinutes: -1,
    });

    // User cancels the transaction
    await financeService.cancelTransactionAndSave(tx.id);

    const mockHandler = vi.fn().mockResolvedValue(undefined);
    cooldownManager.setHandler(mockHandler);

    const processed = await cooldownManager.processDueCooldowns();
    expect(processed).toBe(0);
    expect(mockHandler).not.toHaveBeenCalled();
  });
});
