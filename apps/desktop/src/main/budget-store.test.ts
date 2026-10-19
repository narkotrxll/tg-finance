import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BudgetStore, isBublikDatabase } from "./budget-store";
import { openDatabase } from "./database";
import { assertBotDatabase, createBudget, DESKTOP_HOUSEHOLD } from "./setup";

describe("BudgetStore", () => {
  let dir: string;
  let store: BudgetStore;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "bublik-store-"));
    store = new BudgetStore();
  });
  afterEach(async () => {
    store.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("notices what another process (the bot) writes", () => {
    const file = join(dir, "finance.db");
    store.open(file, dir);
    expect(store.changedElsewhere()).toBe(false);

    const bot = new Database(file);
    bot.prepare("INSERT INTO financial_profile (user_id, monthly_income, updated_at) VALUES ('42', 100, 0)").run();
    expect(store.changedElsewhere()).toBe(true);
    expect(store.changedElsewhere()).toBe(false);
    bot.close();
  });

  it("creates a budget once", async () => {
    store.open(join(dir, "bublik.db"), dir);
    const input = {
      monthlyIncomeCents: 40_000_00,
      payday: { type: "monthly" as const, day: 5 },
      currency: "UAH" as const,
    };
    await createBudget(store, input, "uk");
    const [profile] = await store.finance.getAllProfiles();
    expect(profile).toMatchObject({ userId: DESKTOP_HOUSEHOLD, monthlyIncome: 40_000_00, paydayDayOfMonth: 5 });
    await expect(createBudget(store, input, "uk")).rejects.toMatchObject({ code: "alreadySetUp" });
  });

  it("stores a last-day payday", async () => {
    store.open(join(dir, "bublik.db"), dir);
    await createBudget(store, { monthlyIncomeCents: 1_00, payday: { type: "last_day" }, currency: "EUR" }, "en");
    const [profile] = await store.finance.getAllProfiles();
    expect(profile).toMatchObject({ paydayScheduleType: "last_day", currency: "EUR", language: "en" });
  });
});

describe("bot database check", () => {
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), "bublik-check-"))));
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("accepts a database with the budget tables", () => {
    const file = join(dir, "finance.db");
    openDatabase(file).sqlite.close();
    expect(isBublikDatabase(file)).toBe(true);
    expect(() => assertBotDatabase(file)).not.toThrow();
  });

  it("refuses other files without changing them", async () => {
    const text = join(dir, "notes.db");
    await writeFile(text, "not a database");
    const other = join(dir, "other.db");
    new Database(other).exec("CREATE TABLE photos (id INTEGER)");

    expect(isBublikDatabase(text)).toBe(false);
    expect(isBublikDatabase(other)).toBe(false);
    expect(isBublikDatabase(join(dir, "missing.db"))).toBe(false);
    expect(() => assertBotDatabase(other)).toThrow(expect.objectContaining({ code: "notBublikDatabase" }));
  });
});
