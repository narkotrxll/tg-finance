import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import { MonobankService } from "@bublik/core/services/monobank.js";
import { MonobankSyncScheduler } from "../src/scheduler/monobank_sync.js";

describe("Monobank Multi-Card Integration & Shared Statistics", () => {
  let sqlite: Database.Database;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let financeService: FinanceService;

  beforeEach(() => {
    // In-memory isolated database for tests (never touches finance.db)
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    db = drizzle(sqlite, { schema });
    financeService = new FinanceService(db);
  });

  afterEach(() => {
    sqlite.close();
    vi.restoreAllMocks();
  });

  describe("ISO 18245 MCC & Brand Auto-Categorization", () => {
    it("should correctly map supermarket MCCs and merchant names to groceries", () => {
      expect(MonobankService.mapMccToCategory(5411, "Сільпо")).toBe("groceries");
      expect(MonobankService.mapMccToCategory(5411, "АТБ-Маркет")).toBe("groceries");
      expect(MonobankService.mapMccToCategory(5422, "М'ясний двір")).toBe("groceries");
      expect(MonobankService.mapMccToCategory(5499, "Продукти")).toBe("groceries");
    });

    it("should correctly map dining and treats to fun_food", () => {
      expect(MonobankService.mapMccToCategory(5812, "Ресторан")).toBe("fun_food");
      expect(MonobankService.mapMccToCategory(5814, "McDonald's")).toBe("fun_food");
      expect(MonobankService.mapMccToCategory(5813, "Бар Тверезість")).toBe("fun_food");
      expect(MonobankService.mapMccToCategory(5462, "Львівські пляцки")).toBe("fun_food");
      expect(MonobankService.mapMccToCategory(6012, "Glovo")).toBe("fun_food");
      expect(MonobankService.mapMccToCategory(6012, "Bolt Food")).toBe("fun_food");
    });

    it("should correctly map transport and fuel to transport", () => {
      expect(MonobankService.mapMccToCategory(4121, "Uklon")).toBe("transport");
      expect(MonobankService.mapMccToCategory(4121, "Uber")).toBe("transport");
      expect(MonobankService.mapMccToCategory(5541, "WOG")).toBe("transport");
      expect(MonobankService.mapMccToCategory(5542, "OKKO")).toBe("transport");
    });

    it("should correctly map utilities and telecommunications to housing_utilities", () => {
      expect(MonobankService.mapMccToCategory(4900, "Київводоканал")).toBe("housing_utilities");
      expect(MonobankService.mapMccToCategory(4814, "Kyivstar")).toBe("housing_utilities");
      expect(MonobankService.mapMccToCategory(4816, "Lanet Internet")).toBe("housing_utilities");
    });

    it("should correctly map pharmacies to health", () => {
      expect(MonobankService.mapMccToCategory(5912, "Аптека Подорожник")).toBe("health");
      expect(MonobankService.mapMccToCategory(8011, "Медичний центр")).toBe("health");
    });

    it("should correctly map electronics and gadgets to electronics", () => {
      expect(MonobankService.mapMccToCategory(5732, "Rozetka")).toBe("electronics");
      expect(MonobankService.mapMccToCategory(5732, "Comfy")).toBe("electronics");
    });

    it("should correctly map digital services to subscriptions", () => {
      expect(MonobankService.mapMccToCategory(4899, "Megogo")).toBe("subscriptions");
      expect(MonobankService.mapMccToCategory(5815, "Spotify")).toBe("subscriptions");
    });
  });

  describe("Multi-Card Account Management", () => {
    it("should allow linking multiple cards for the same user with custom labels", async () => {
      await financeService.setIncome({
        userId: "user_couple",
        monthlyIncomeCents: 6000000,
      });

      // 1. Link user's card
      const card1 = await financeService.addMonobankAccount({
        userId: "user_couple",
        token: "token_user_1",
        accountName: "Моя Black Card",
        accountId: "acc_1",
        maskedPan: "537541******1111",
      });

      // 2. Link partner's card
      const card2 = await financeService.addMonobankAccount({
        userId: "user_couple",
        token: "token_girlfriend_2",
        accountName: "Карта девушки",
        accountId: "acc_2",
        maskedPan: "537541******2222",
      });

      expect(card1.id).toBeDefined();
      expect(card2.id).toBeDefined();

      const userAccounts = await financeService.getMonobankAccounts("user_couple");
      expect(userAccounts.length).toBe(2);
      expect(userAccounts[0].accountName).toBe("Моя Black Card");
      expect(userAccounts[1].accountName).toBe("Карта девушки");
    });

    it("should remove a linked card without affecting the other card", async () => {
      await financeService.setIncome({
        userId: "user_couple",
        monthlyIncomeCents: 6000000,
      });

      const card1 = await financeService.addMonobankAccount({
        userId: "user_couple",
        token: "token_1",
        accountName: "Card 1",
        accountId: "acc_1",
      });

      const card2 = await financeService.addMonobankAccount({
        userId: "user_couple",
        token: "token_2",
        accountName: "Card 2",
        accountId: "acc_2",
      });

      const removed = await financeService.removeMonobankAccount(card1.id, "user_couple");
      expect(removed).toBe(true);

      const remaining = await financeService.getMonobankAccounts("user_couple");
      expect(remaining.length).toBe(1);
      expect(remaining[0].id).toBe(card2.id);
    });
  });

  describe("Transaction Deduplication & Recording", () => {
    it("should record a new Monobank transaction and ignore duplicate externalId", async () => {
      await financeService.setIncome({
        userId: "user_dedup",
        monthlyIncomeCents: 5000000,
      });

      // First insertion
      const res1 = await financeService.recordMonobankExpense({
        userId: "user_dedup",
        amountCents: 25000, // 250 UAH
        itemName: "Сільпо",
        category: "groceries",
        externalId: "mono_unique_tx_123",
        cardLabel: "Моя карта",
      });

      expect(res1).not.toBeNull();
      expect(res1?.transaction.itemName).toBe("Сільпо");
      expect(res1?.transaction.externalId).toBe("mono_unique_tx_123");
      expect(res1?.transaction.source).toBe("monobank");

      // Second insertion with identical externalId (duplicate)
      const res2 = await financeService.recordMonobankExpense({
        userId: "user_dedup",
        amountCents: 25000,
        itemName: "Сільпо",
        category: "groceries",
        externalId: "mono_unique_tx_123",
        cardLabel: "Моя карта",
      });

      expect(res2).toBeNull(); // Skipped as duplicate!
    });
  });

  describe("Shared Statistics Pooling (User + Partner)", () => {
    it("should pool expenses from both cards into one unified budget and category breakdown", async () => {
      await financeService.setIncome({
        userId: "shared_household",
        monthlyIncomeCents: 6000000, // 60,000 UAH
        paydayDayOfMonth: 0, // floating month
      });

      // 1. User spends 450 UAH on groceries via Card 1
      await financeService.recordMonobankExpense({
        userId: "shared_household",
        amountCents: 45000,
        itemName: "Сільпо",
        category: "groceries",
        externalId: "tx_card1_groceries",
        cardLabel: "Моя Black Card",
      });

      // 2. Girlfriend spends 250 UAH on fast food via Card 2
      await financeService.recordMonobankExpense({
        userId: "shared_household",
        amountCents: 25000,
        itemName: "McDonald's",
        category: "fun_food",
        externalId: "tx_card2_mcd",
        cardLabel: "Карта девушки",
      });

      // 3. Girlfriend spends 120 UAH on taxi via Card 2
      await financeService.recordMonobankExpense({
        userId: "shared_household",
        amountCents: 12000,
        itemName: "Bolt Taxi",
        category: "transport",
        externalId: "tx_card2_bolt",
        cardLabel: "Карта девушки",
      });

      // Telemetry verification
      const telemetry = await financeService.getFinancialTelemetry("shared_household");
      expect(telemetry).not.toBeNull();

      // Total spent today should sum ALL cards: 450 + 250 + 120 = 820 UAH (82000 cents)
      expect(telemetry?.todaySpent).toBe(82000);

      // Category statistics verification
      const stats = await financeService.getCategoryStatistics("shared_household");
      expect(stats.totalSpent).toBe(82000);

      const groceriesCat = stats.stats.find((c) => c.category === "groceries");
      expect(groceriesCat).toBeDefined();
      expect(groceriesCat?.amountCents).toBe(45000);
      expect(groceriesCat?.sampleItems?.[0]).toContain("Сільпо");

      const funFoodCat = stats.stats.find((c) => c.category === "fun_food");
      expect(funFoodCat).toBeDefined();
      expect(funFoodCat?.amountCents).toBe(25000);
      expect(funFoodCat?.sampleItems?.[0]).toContain("McDonald's");

      const transportCat = stats.stats.find((c) => c.category === "transport");
      expect(transportCat).toBeDefined();
      expect(transportCat?.amountCents).toBe(12000);
      expect(transportCat?.sampleItems?.[0]).toContain("Bolt Taxi");
    });
  });

  describe("Monobank Polling Scheduler & Rate Limiting", () => {
    it("should process statement items and notify on newly detected debits", async () => {
      await financeService.setIncome({
        userId: "user_poll",
        monthlyIncomeCents: 5000000,
      });
      await financeService.setLanguage("user_poll", "uk");

      const account = await financeService.addMonobankAccount({
        userId: "user_poll",
        token: "mock_token",
        accountName: "Моя карта",
        accountId: "acc_poll",
        lastSyncTime: Math.floor(Date.now() / 1000) - 3600, // 1 hour ago
      });

      // Mock getStatement response with 1 purchase and 1 incoming transfer
      vi.spyOn(MonobankService, "getStatement").mockResolvedValueOnce([
        {
          id: "tx_monobank_mock_1",
          time: Math.floor(Date.now() / 1000) - 60,
          description: "WOG Заправка",
          mcc: 5541,
          originalMcc: 5541,
          amount: -65000, // -650 UAH (debit)
          operationAmount: -65000,
          currencyCode: 980,
          commissionRate: 0,
          cashbackAmount: 0,
          balance: 100000,
          hold: false,
        },
        {
          id: "tx_monobank_mock_2",
          time: Math.floor(Date.now() / 1000) - 30,
          description: "Перевод от друга",
          mcc: 4829,
          originalMcc: 4829,
          amount: 50000, // +500 UAH (credit, not expense)
          operationAmount: 50000,
          currencyCode: 980,
          commissionRate: 0,
          cashbackAmount: 0,
          balance: 150000,
          hold: false,
        },
      ]);

      const sentNotifications: string[] = [];
      const scheduler = new MonobankSyncScheduler(financeService, async (userId, msg) => {
        sentNotifications.push(msg);
      });

      const imported = await scheduler.syncAccount(account, { notify: true });

      // Both operations are stored: the debit as spending, the incoming transfer as income
      expect(imported).toBe(2);
      expect(sentNotifications.length).toBe(2);
      expect(sentNotifications[0]).toContain("WOG Заправка");
      expect(sentNotifications[0]).toContain("650");
      expect(sentNotifications[1]).toContain("Надходження");
      expect(sentNotifications[1]).toContain("500");

      const history = await financeService.getRecentTransactions("user_poll");
      expect(history.find((tx) => tx.externalId === "tx_monobank_mock_1")?.kind).toBe("expense");
      expect(history.find((tx) => tx.externalId === "tx_monobank_mock_2")?.kind).toBe("income");

      // Income is not spending: only the 650 UAH purchase counts today
      const telemetry = await financeService.getFinancialTelemetry("user_poll");
      expect(telemetry?.todaySpent).toBe(65000);
    });

    it("should prevent duplicate polling within the 60-second rate limit window", async () => {
      await financeService.setIncome({
        userId: "user_rate_limit",
        monthlyIncomeCents: 5000000,
      });

      await financeService.addMonobankAccount({
        userId: "user_rate_limit",
        token: "token_rate_check",
        accountName: "Card",
        accountId: "acc_1",
        lastSyncTime: Math.floor(Date.now() / 1000) - 500,
      });

      vi.spyOn(MonobankService, "getStatement").mockResolvedValue([]);

      const scheduler = new MonobankSyncScheduler(financeService);

      // First sync succeeds
      const firstSync = await scheduler.manualSyncUser("user_rate_limit");
      expect(firstSync.success).toBe(true);

      // Immediate second sync is rejected by rate limiter
      const secondSync = await scheduler.manualSyncUser("user_rate_limit");
      expect(secondSync.success).toBe(false);
      expect(secondSync.waitSeconds).toBeGreaterThan(0);
      expect(secondSync.waitSeconds).toBeLessThanOrEqual(60);
    });
  });
});
