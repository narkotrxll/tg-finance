import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { configureSecretKey } from "@bublik/core/security/secrets.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  copyName,
  DAILY_COPIES_KEPT,
  dailyCopies,
  inspectBackup,
  prepareRestore,
  replaceDatabase,
  saveCopy,
  writeDailyCopy,
  writeSafetyCopy,
} from "./backup";
import { BudgetStore } from "./budget-store";
import { createBudget, DESKTOP_HOUSEHOLD } from "./setup";

const budget = {
  monthlyIncomeCents: 30_000_00,
  payday: { type: "monthly" as const, day: 5 },
  currency: "UAH" as const,
};

function addOperation(file: string, name: string, at: Date): void {
  const sqlite = new Database(file);
  sqlite
    .prepare("INSERT INTO transactions (user_id, amount, item_name, status, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(DESKTOP_HOUSEHOLD, 120_00, name, "approved_spent", Math.floor(at.getTime() / 1000));
  sqlite.close();
}

describe("backups", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-backup-"));
    store = new BudgetStore();
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, budget, "uk");
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("saves one self-contained file that reads like the original", async () => {
    addOperation(join(dir, "bublik.db"), "Кава", new Date(2026, 9, 20, 9));
    const copy = join(dir, "out", "bublik-copy.db");
    await mkdir(join(dir, "out"));
    await saveCopy(store, copy);

    expect(readdirSync(join(dir, "out"))).toEqual(["bublik-copy.db"]);
    const info = inspectBackup(copy);
    expect(info).toMatchObject({ name: "bublik-copy.db", budgets: 1, operations: 1, cards: 0 });
    expect(info.lastOperation).toBe(new Date(2026, 9, 20, 9).toISOString());
  });

  it("makes one copy a day and keeps the last week", async () => {
    const folder = join(dir, "backups");
    await mkdir(folder);
    for (let day = 1; day <= DAILY_COPIES_KEPT + 2; day++) {
      await writeFile(join(folder, copyName(new Date(2026, 8, day))), "old");
    }
    await writeFile(join(folder, "bublik-2026-09-01-before-restore-101500.db"), "safety");

    const now = new Date(2026, 9, 26, 19, 40);
    expect(await writeDailyCopy(store, folder, now)).toBe(join(folder, "bublik-2026-10-26.db"));
    expect(await writeDailyCopy(store, folder, now)).toBeNull();

    const kept = dailyCopies(folder).map((c) => c.day);
    expect(kept).toHaveLength(DAILY_COPIES_KEPT);
    expect(kept[0]).toBe("2026-10-26");
    expect(kept.at(-1)).toBe("2026-09-04");
    // The copy taken before a restore is not one of the daily ones and stays.
    expect(existsSync(join(folder, "bublik-2026-09-01-before-restore-101500.db"))).toBe(true);
  });

  it("names the copy taken before a restore by the time", async () => {
    const file = await writeSafetyCopy(store, join(dir, "backups"), new Date(2026, 9, 26, 8, 5, 9));
    expect(file).toBe(join(dir, "backups", "bublik-2026-10-26-before-restore-080509.db"));
    expect(inspectBackup(file).budgets).toBe(1);
  });

  it("refuses a file that is not a Bublik database", async () => {
    const other = join(dir, "other.db");
    new Database(other).exec("CREATE TABLE notes (id INTEGER)").close();
    expect(() => inspectBackup(other)).toThrow(expect.objectContaining({ code: "notBackup" }));

    const text = join(dir, "notes.txt");
    await writeFile(text, "not a database");
    expect(() => inspectBackup(text)).toThrow(expect.objectContaining({ code: "notBackup" }));
    await expect(prepareRestore(other, join(dir, "work.db"))).rejects.toMatchObject({ code: "notBackup" });
    expect(existsSync(join(dir, "work.db"))).toBe(false);
  });

  it("restores a copy in place of the app's database", async () => {
    const own = join(dir, "bublik.db");
    const copy = join(dir, "copy.db");
    addOperation(own, "До копії", new Date(2026, 9, 20));
    await saveCopy(store, copy);
    addOperation(own, "Після копії", new Date(2026, 9, 21));

    const work = `${own}.restore`;
    await prepareRestore(copy, work);
    store.close();
    replaceDatabase(work, own);
    store.open(own, dir);

    const operations = await store.finance.getTransactionsBetween(DESKTOP_HOUSEHOLD, new Date(2026, 0), new Date());
    expect(operations.map((tx) => tx.itemName)).toEqual(["До копії"]);
    expect(existsSync(work)).toBe(false);
  });

  it("moves the bot's bank tokens to the app's key when importing its database", async () => {
    // The bot's folder: finance.db with a token encrypted by the key next to it.
    const botFolder = join(dir, "bot", "data");
    await mkdir(botFolder, { recursive: true });
    await writeFile(join(botFolder, ".encryption-key"), "bot-secret\n");
    const bot = new BudgetStore();
    bot.open(join(botFolder, "finance.db"), botFolder);
    await createBudget(bot, budget, "uk");
    await bot.finance.addMonobankAccount({
      userId: DESKTOP_HOUSEHOLD,
      token: "u-bot-token",
      accountName: "Чорна",
      accountId: "acc-1",
    });
    bot.close();

    // Back to the app's key, as when the app is running.
    configureSecretKey("app-secret");
    const source = join(botFolder, "finance.db");
    expect(inspectBackup(source)).toMatchObject({ cards: 1, cardsToReconnect: 0 });

    const work = join(dir, "work.db");
    await prepareRestore(source, work);
    const restored = new BudgetStore();
    // A key file with the same secret the test made active.
    await writeFile(join(dir, ".encryption-key"), "app-secret\n");
    restored.open(work, dir);
    const [account] = await restored.finance.getMonobankAccounts(DESKTOP_HOUSEHOLD);
    expect(account?.token).toBe("u-bot-token");
    restored.close();
  });

  it("counts the cards whose token this computer cannot read", async () => {
    configureSecretKey("another-computer");
    await store.finance.addMonobankAccount({
      userId: DESKTOP_HOUSEHOLD,
      token: "u-token",
      accountName: "Біла",
      accountId: "acc-2",
    });
    const copy = join(dir, "elsewhere", "copy.db");
    await mkdir(join(dir, "elsewhere"));
    await saveCopy(store, copy);
    await utimes(copy, new Date(2026, 9, 1), new Date(2026, 9, 1));

    configureSecretKey("this-computer");
    expect(inspectBackup(copy)).toMatchObject({
      cards: 1,
      cardsToReconnect: 1,
      changedAt: new Date(2026, 9, 1).toISOString(),
    });
  });
});
