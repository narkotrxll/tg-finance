import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import * as schema from "@bublik/core/db/schema.js";
import { FinanceService } from "@bublik/core/engine/service.js";

const TTL = 90_000;
const at = (seconds: number) => new Date(Date.UTC(2026, 9, 26, 12, 0, seconds));

describe("Who syncs the bank when the bot and the app share a database", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;

  beforeEach(() => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    fs = new FinanceService(drizzle(sqlite, { schema }) as any);
  });
  afterEach(() => sqlite.close());

  const claim = (holder: string, preferred: boolean, seconds: number) =>
    fs.claimSyncLease(holder, { preferred, ttlMs: TTL, now: at(seconds) });

  it("lets the app sync while the bot is quiet, and hands it back the moment the bot runs", async () => {
    expect(await fs.getSyncLease()).toBeNull();
    expect(await claim("desktop", false, 0)).toBe(true);
    expect(await claim("bot", true, 10)).toBe(true);
    expect(await claim("desktop", false, 20)).toBe(false);
    expect((await fs.getSyncLease())?.holder).toBe("bot");
  });

  it("takes over from a bot that stopped", async () => {
    await claim("bot", true, 0);
    expect(await claim("desktop", false, 89)).toBe(false);
    expect(await claim("desktop", false, 91)).toBe(true);
    expect(await fs.getSyncLease()).toEqual({ holder: "desktop", renewedAt: at(91) });
  });

  it("renews its own lease without writing on every tick", async () => {
    await claim("bot", true, 0);
    expect(await claim("bot", true, 15)).toBe(true);
    expect((await fs.getSyncLease())?.renewedAt).toEqual(at(0));
    expect(await claim("bot", true, 31)).toBe(true);
    expect((await fs.getSyncLease())?.renewedAt).toEqual(at(31));
  });
});
