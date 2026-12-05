import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import * as schema from "@bublik/core/db/schema.js";
import { categoryLimitState, categoryReport, reportRange, spendingReport } from "@bublik/core/engine/reports.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { formatBankNotification } from "../src/bot/bank_notifications.js";

const H = "household";
// 20 October 2026, noon in Kyiv; payday on the 5th, so the period began on 5 October.
const NOW = new Date("2026-10-20T09:00:00Z");

describe("Category limits and reports", () => {
  let sqlite: Database.Database;
  let fs: FinanceService;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    db = drizzle(sqlite, { schema });
    fs = new FinanceService(db as any);
    await fs.setIncome({ userId: H, monthlyIncomeCents: 40_000_00, paydayDayOfMonth: 5, currency: "UAH" });
  });
  afterEach(() => sqlite.close());

  async function spend(itemName: string, amount: number, category: string, createdAt: Date, kind = "expense") {
    await db.insert(schema.transactions).values({
      userId: H,
      amount,
      itemName,
      category,
      status: "approved_spent",
      kind: kind as "expense",
      direction: kind === "refund" ? "in" : "out",
      createdAt,
    });
  }

  it("stores, changes and removes a limit", async () => {
    await fs.setCategoryLimit(H, "groceries", 5_000_00);
    await fs.setCategoryLimit(H, "groceries", 6_000_00);
    await fs.setCategoryLimit(H, "subscriptions", 500_00);
    expect([...(await fs.getCategoryLimits(H))]).toEqual([
      ["groceries", 6_000_00],
      ["subscriptions", 500_00],
    ]);
    await fs.setCategoryLimit(H, "subscriptions", null);
    expect([...(await fs.getCategoryLimits(H)).keys()]).toEqual(["groceries"]);
  });

  it("shows limits in the current period only, including untouched categories", async () => {
    await fs.setCategoryLimit(H, "groceries", 5_000_00);
    await fs.setCategoryLimit(H, "pets", 1_000_00);
    await spend("Сільпо", 1_200_00, "groceries", new Date("2026-10-10T10:00:00Z"));

    const current = await spendingReport(fs, H, "current", NOW);
    expect(current!.categories.find((c) => c.category === "groceries")).toMatchObject({
      amount: 1_200_00,
      limit: 5_000_00,
    });
    expect(current!.categories.find((c) => c.category === "pets")).toMatchObject({ amount: 0, limit: 1_000_00 });

    const month = await spendingReport(fs, H, "thisMonth", NOW);
    expect(month!.categories.every((c) => c.limit === null)).toBe(true);
    expect(await categoryLimitState(fs, H, "groceries", NOW)).toEqual({ spent: 1_200_00, limit: 5_000_00 });
    expect(await categoryLimitState(fs, H, "transport", NOW)).toBeNull();
  });

  it("covers calendar presets and custom dates, compared with the stretch before", async () => {
    const month = await reportRange(fs, H, "thisMonth", NOW);
    expect(month.range.from.toISOString()).toBe("2026-09-30T21:00:00.000Z");
    expect(month.before.from.toISOString()).toBe("2026-08-31T21:00:00.000Z");
    // The same 19⅓ days of September, not all of it
    expect(month.before.to.getTime() - month.before.from.getTime()).toBe(NOW.getTime() - month.range.from.getTime());

    const last = await reportRange(fs, H, "lastMonth", NOW);
    expect(last.range.from.toISOString()).toBe("2026-08-31T21:00:00.000Z");
    expect(last.range.to.toISOString()).toBe("2026-09-30T20:59:59.999Z");

    const year = await reportRange(fs, H, "thisYear", NOW);
    expect(year.range.from.toISOString()).toBe("2025-12-31T22:00:00.000Z");

    await spend("Сільпо", 300_00, "groceries", new Date("2026-03-10T10:00:00Z"));
    const report = await spendingReport(fs, H, "thisYear", NOW);
    expect(report).toMatchObject({ period: "thisYear", step: "month", total: 300_00 });
    expect(report!.daily.find((d) => d.date === "2026-03")?.amount).toBe(300_00);

    const custom = await spendingReport(
      fs,
      H,
      { from: new Date("2026-03-01T00:00:00Z"), to: new Date("2026-03-31T00:00:00Z") },
      NOW
    );
    expect(custom).toMatchObject({ period: "custom", step: "day", total: 300_00 });
  });

  it("compares dates picked by hand like the preset they look like", async () => {
    // 1–20 October picked by hand on 20 October: the same as "This month"
    const month = await reportRange(fs, H, "thisMonth", NOW);
    const picked = await reportRange(fs, H, { from: month.range.from, to: NOW }, NOW);
    expect(picked.before).toEqual(month.before);

    // Whole months against whole months: September against all of August
    const september = await reportRange(
      fs,
      H,
      { from: new Date("2026-08-31T21:00:00.000Z"), to: new Date("2026-09-30T20:59:59.999Z") },
      NOW
    );
    expect(september.before.from.toISOString()).toBe("2026-07-31T21:00:00.000Z");
    expect(september.before.to.toISOString()).toBe("2026-08-31T20:59:59.999Z");

    // From a payday (the 5th): the same stretch of the period before
    const current = await reportRange(fs, H, "current", NOW);
    const fromPayday = await reportRange(fs, H, { from: current.range.from, to: NOW }, NOW);
    expect(fromPayday.before).toEqual(current.before);

    // Anything else: the days just before
    const week = await reportRange(
      fs,
      H,
      { from: new Date("2026-10-11T21:00:00.000Z"), to: new Date("2026-10-18T20:59:59.999Z") },
      NOW
    );
    expect(week.before.from.toISOString()).toBe("2026-10-04T21:00:00.000Z");
    expect(week.before.to.toISOString()).toBe("2026-10-11T20:59:59.999Z");
  });

  it("looks at one category up close", async () => {
    await fs.setCategoryLimit(H, "groceries", 3_000_00);
    await spend("Сільпо", 1_000_00, "groceries", new Date("2026-10-06T10:00:00Z"));
    await spend("Сільпо", 500_00, "groceries", new Date("2026-10-12T10:00:00Z"));
    await spend("АТБ", 400_00, "groceries", new Date("2026-10-15T10:00:00Z"));
    await spend("Сільпо", 100_00, "groceries", new Date("2026-10-16T10:00:00Z"), "refund");
    await spend("Кава", 300_00, "fun_food", new Date("2026-10-15T10:00:00Z"));
    await spend("АТБ", 2_000_00, "groceries", new Date("2026-09-20T10:00:00Z"));

    const r = (await categoryReport(fs, H, "groceries", "current", NOW))!;
    expect(r).toMatchObject({ amount: 1_800_00, limit: 3_000_00, share: 86 });
    expect(r.merchants).toEqual([
      { title: "Сільпо", amount: 1_400_00, count: 2 },
      { title: "АТБ", amount: 400_00, count: 1 },
    ]);
    expect(r.operations.map((o) => o.amount)).toEqual([-100_00, 400_00, 500_00, 1_000_00]);
    expect(r.history).toHaveLength(6);
    expect(r.history.at(-1)!.amount).toBe(1_800_00);
    expect(r.history.at(-2)!.amount).toBe(2_000_00);
    // 15 of about 31 days gone: on pace for more than the limit
    expect(r.projected!).toBeGreaterThan(3_000_00);

    const before = (await categoryReport(fs, H, "groceries", "previous", NOW))!;
    expect(before).toMatchObject({ amount: 2_000_00, limit: null, projected: null });
  });

  it("tells in the card message how the category stands against its limit", () => {
    const tx = {
      id: 1,
      amount: 600_00,
      itemName: "Сільпо",
      category: "groceries",
      kind: "expense",
      direction: "out",
      cardLabel: "Чорна",
      obligationId: null,
      isSalary: false,
    } as unknown as schema.Transaction;
    const under = formatBankNotification({
      tx,
      lang: "ru",
      currency: "UAH",
      categoryLimit: { spent: 4_200_00, limit: 5_000_00 },
    });
    expect(under).toContain("4 200");
    expect(under).toContain("5 000");
    const over = formatBankNotification({
      tx,
      lang: "ru",
      currency: "UAH",
      categoryLimit: { spent: 5_200_00, limit: 5_000_00 },
    });
    expect(over).toContain("превышен");
  });
});
