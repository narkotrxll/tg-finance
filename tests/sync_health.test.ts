import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { MonobankService } from "@bublik/core/services/monobank.js";
import { MonobankSyncScheduler } from "../src/scheduler/monobank_sync.js";

const OWNER = "100";
const NOW = new Date(2026, 9, 3, 12, 0, 0);

describe("Monobank sync when the bank does not answer", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;
  let scheduler: MonobankSyncScheduler;
  let sent: string[];
  let clientInfo: ReturnType<typeof vi.spyOn>;
  let statement: ReturnType<typeof vi.spyOn>;
  const requests = () => clientInfo.mock.calls.length + statement.mock.calls.length;

  const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    fs = new FinanceService(drizzle(sqlite, { schema }));
    sent = [];
    scheduler = new MonobankSyncScheduler(fs, async (_to, text) => {
      sent.push(text);
    });
    // Running without the interval timer: the test drives the ticks itself
    (scheduler as any).isRunning = true;

    await fs.ensureProfile(OWNER, "ru");
    await fs.addMonobankAccount({
      userId: OWNER,
      memberId: OWNER,
      token: "token_owner",
      accountName: "Чорна ••1111",
      accountId: "acc_owner",
      iban: "UA111",
      balance: 1_000_000,
      lastSyncTime: Math.floor(Date.now() / 1000) - 3600,
    });
    clientInfo = vi.spyOn(MonobankService, "getClientInfo").mockRejectedValue(new Error("fetch failed"));
    statement = vi.spyOn(MonobankService, "getStatement").mockRejectedValue(new Error("fetch failed"));
  });

  afterEach(() => {
    scheduler.stop();
    sqlite.close();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("waits longer after every failed request", async () => {
    await scheduler.pollAllAccounts();
    expect(requests()).toBe(1);

    advance(61_000);
    await scheduler.pollAllAccounts();
    expect(requests()).toBe(2);

    // After the second failure the token waits two minutes
    advance(61_000);
    await scheduler.pollAllAccounts();
    expect(requests()).toBe(2);
    advance(61_000);
    await scheduler.pollAllAccounts();
    expect(requests()).toBe(3);
  });

  it("tells the card owner once after two hours and again when the bank is back", async () => {
    for (let i = 0; i < 12; i++) {
      await scheduler.pollAllAccounts();
      advance(30 * 60_000);
    }
    const alerts = sent.filter((m) => m.includes("Monobank"));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain("не получается");

    clientInfo.mockResolvedValue({ clientId: "c1", name: "Саша", accounts: [], jars: [] });
    statement.mockResolvedValue([]);
    await scheduler.pollAllAccounts();
    expect(sent.at(-1)).toContain("восстановлена");
  });
});
