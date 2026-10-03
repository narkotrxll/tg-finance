import { describe, it, expect, beforeEach } from "vitest";
import { MonobankService } from "../src/services/monobank.js";
import { createDatabase } from "../src/db/index.js";
import { initDatabaseTables } from "../src/db/migrate.js";
import { FinanceService } from "../src/engine/service.js";

describe("Monobank Credits & Installments Auto-Detection & 1-Click Import", () => {
  let financeService: FinanceService;

  beforeEach(async () => {
    const conn = createDatabase(":memory:");
    initDatabaseTables(conn.sqlite);
    financeService = new FinanceService(conn.db);

    await financeService.setIncome({
      userId: "user_test_credits",
      monthlyIncomeCents: 5000000,
      currency: "UAH",
    });
  });

  it("detects used credit limit and computes 5% minimum payment", () => {
    const accounts = [
      {
        id: "acc_1",
        name: "Черная карта (••9151)",
        creditLimit: 6000000, // 60,000 UAH limit
        balance: 4000000, // 40,000 UAH balance -> 20,000 UAH used
      },
      {
        id: "acc_2",
        name: "Белая карта",
        creditLimit: 0,
        balance: 100000,
      },
    ];

    const detected = MonobankService.detectCreditsAndInstallments({
      accounts,
      statementItems: [],
      existingDebts: [],
    });

    expect(detected.length).toBe(1);
    const credit = detected[0];
    expect(credit.sourceType).toBe("credit_limit");
    expect(credit.totalBalanceCents).toBe(2000000); // 20,000 UAH
    expect(credit.monthlyAmountCents).toBe(100000); // 5% of 20,000 = 1,000 UAH
    expect(credit.dueDayOfMonth).toBe(25);
    expect(credit.isAlreadyImported).toBe(false);
  });

  it("detects regular installments and identifies early manual payments", () => {
    const time27thAug = 1756285200; // ~27th day of month

    const statementItems = [
      {
        id: "tx_inst_1",
        time: time27thAug,
        description: "Погашення наступного платежу",
        mcc: 4829,
        originalMcc: 4829,
        amount: -249900, // 2,499.00 UAH
        operationAmount: -249900,
        currencyCode: 980,
        commissionRate: 0,
        cashbackAmount: 0,
        balance: 100000,
        hold: false,
        cardLabel: "Черная карта (••9151)",
      },
      {
        id: "tx_inst_2",
        time: time27thAug,
        description: "Погашення наступного платежу",
        mcc: 4829,
        originalMcc: 4829,
        amount: -214900, // 2,149.00 UAH
        operationAmount: -214900,
        currencyCode: 980,
        commissionRate: 0,
        cashbackAmount: 0,
        balance: 100000,
        hold: false,
        cardLabel: "Черная карта (••9151)",
      },
      {
        id: "tx_sense",
        time: 1757322000, // ~8th day of month
        description: "Списання Sense Bank",
        mcc: 4829,
        originalMcc: 4829,
        amount: -15600, // 156.00 UAH
        operationAmount: -15600,
        currencyCode: 980,
        commissionRate: 0,
        cashbackAmount: 0,
        balance: 100000,
        hold: false,
        cardLabel: "Черная карта (••9151)",
      },
    ];

    const detected = MonobankService.detectCreditsAndInstallments({
      accounts: [],
      statementItems,
      existingDebts: [],
    });

    expect(detected.length).toBe(3);

    const inst1 = detected.find((d) => d.monthlyAmountCents === 249900);
    expect(inst1).toBeDefined();
    expect(inst1!.sourceType).toBe("installment");
    expect(inst1!.isEarlyPayment).toBe(true);
    expect(inst1!.suggestedDueDay).toBeDefined(); // suggested date ~1st-5th

    const sense = detected.find((d) => d.monthlyAmountCents === 15600);
    expect(sense).toBeDefined();
    expect(sense!.sourceType).toBe("external_bank");
    expect(sense!.name).toContain("Sense Bank");
    expect(sense!.isEarlyPayment).toBe(false);
  });

  it("marks already imported debts to prevent duplicates", () => {
    const existingDebts = [
      {
        name: "Рассрочка Monobank",
        amount: 249900,
        totalBalance: 999600,
      },
    ];

    const statementItems = [
      {
        id: "tx_1",
        time: 1756285200,
        description: "Погашення наступного платежу",
        mcc: 4829,
        originalMcc: 4829,
        amount: -249900,
        operationAmount: -249900,
        currencyCode: 980,
        commissionRate: 0,
        cashbackAmount: 0,
        balance: 100000,
        hold: false,
      },
      {
        id: "tx_2",
        time: 1756285200,
        description: "Оплата частинами",
        mcc: 4829,
        originalMcc: 4829,
        amount: -120000,
        operationAmount: -120000,
        currencyCode: 980,
        commissionRate: 0,
        cashbackAmount: 0,
        balance: 100000,
        hold: false,
      },
    ];

    const detected = MonobankService.detectCreditsAndInstallments({
      accounts: [],
      statementItems,
      existingDebts,
    });

    const d1 = detected.find((d) => d.monthlyAmountCents === 249900);
    const d2 = detected.find((d) => d.monthlyAmountCents === 120000);

    expect(d1!.isAlreadyImported).toBe(true);
    expect(d2!.isAlreadyImported).toBe(false);
  });

  it("imports detected credit into fixedObligations and allows dueDay and balance adjustments", async () => {
    const detectedItem = {
      id: "stmt_inst_249900_27",
      name: "Рассрочка Monobank #1",
      monthlyAmountCents: 249900,
      dueDayOfMonth: 27,
      suggestedDueDay: 4,
      isEarlyPayment: true,
      sourceType: "installment" as const,
      rawDescription: "Погашення наступного платежу",
      lastPaymentDate: "2026-08-27",
    };

    // 1. Import with default/suggested due day
    const imported = await financeService.importMonobankCredit("user_test_credits", detectedItem);
    expect(imported.id).toBeDefined();
    expect(imported.name).toBe("Рассрочка Monobank #1");
    expect(imported.amount).toBe(249900);
    expect(imported.category).toBe("debt");
    expect(imported.dueDayOfMonth).toBe(4); // adopted suggestedDueDay

    // 2. Adjust recurring due day to 1st
    const dayUpdated = await financeService.updateFixedObligationDueDay(
      imported.id,
      "user_test_credits",
      1
    );
    expect(dayUpdated).toBe(true);

    // 3. Set remaining total balance (e.g. 9,996 UAH for 4 installments remaining)
    const balUpdated = await financeService.updateFixedObligationBalance(
      imported.id,
      "user_test_credits",
      999600
    );
    expect(balUpdated).toBe(true);

    // 4. Verify in getFixedObligations
    const obligations = await financeService.getFixedObligations("user_test_credits");
    const found = obligations.find((o) => o.id === imported.id);
    expect(found).toBeDefined();
    expect(found!.dueDayOfMonth).toBe(1);
    expect(found!.totalBalance).toBe(999600);
  });

  it("batch imports all unimported credits cleanly", async () => {
    const items = [
      {
        id: "item_1",
        name: "Рассрочка 1",
        monthlyAmountCents: 249900,
        dueDayOfMonth: 27,
        sourceType: "installment" as const,
        rawDescription: "Погашення",
        lastPaymentDate: "2026-08-27",
        isAlreadyImported: false,
      },
      {
        id: "item_2",
        name: "Sense Bank",
        monthlyAmountCents: 15600,
        dueDayOfMonth: 8,
        sourceType: "external_bank" as const,
        rawDescription: "Списання Sense",
        lastPaymentDate: "2026-09-08",
        isAlreadyImported: false,
      },
      {
        id: "item_3",
        name: "Already added",
        monthlyAmountCents: 50000,
        dueDayOfMonth: 10,
        sourceType: "installment" as const,
        rawDescription: "test",
        lastPaymentDate: "2026-09-01",
        isAlreadyImported: true,
      },
    ];

    const imported = await financeService.importAllMonobankCredits("user_test_credits", items);
    expect(imported.length).toBe(2);

    const all = await financeService.getFixedObligations("user_test_credits");
    expect(all.length).toBe(2);
  });
});
