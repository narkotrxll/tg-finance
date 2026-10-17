import { describe, it, expect } from "vitest";
import {
  classifyBankOperation,
  isTransferPair,
  normalizeMerchant,
  type ClassifierContext,
} from "@bublik/core/services/bank_classifier.js";
import type { MerchantRule } from "@bublik/core/db/schema.js";

const emptyCtx: ClassifierContext = { householdIbans: new Set(), jarTitles: [], rules: [] };

function rule(partial: Partial<MerchantRule>): MerchantRule {
  return {
    id: 1,
    householdId: "h",
    matchField: "description",
    matchValue: "",
    category: null,
    kind: null,
    isSalary: false,
    label: null,
    createdAt: new Date(),
    ...partial,
  };
}

describe("Bank operation classifier", () => {
  it("treats a shop payment as an expense with the merchant category", () => {
    const c = classifyBankOperation({ amount: -45000, description: "Сільпо", mcc: 5411 }, emptyCtx);
    expect(c).toMatchObject({ kind: "expense", direction: "out", category: "groceries" });
  });

  it("treats money back from a shop as a refund in the same category", () => {
    const c = classifyBankOperation({ amount: 120000, description: "Rozetka", mcc: 5732 }, emptyCtx);
    expect(c).toMatchObject({ kind: "refund", direction: "in", category: "electronics" });
  });

  it("recognizes cashback and money from people as income", () => {
    expect(classifyBankOperation({ amount: 3500, description: "Кешбек", mcc: 0 }, emptyCtx)).toMatchObject({
      kind: "income",
      category: "cashback",
    });
    expect(classifyBankOperation({ amount: 50000, description: "Від: Олена К.", mcc: 4829 }, emptyCtx)).toMatchObject({
      kind: "income",
      category: "income",
    });
  });

  it("does not count transfers between own Monobank accounts", () => {
    expect(classifyBankOperation({ amount: -100000, description: "На білу картку", mcc: 4829 }, emptyCtx).kind).toBe(
      "transfer"
    );
    expect(classifyBankOperation({ amount: 100000, description: "З чорної картки", mcc: 4829 }, emptyCtx).kind).toBe(
      "transfer"
    );
  });

  it("does not count a transfer to the partner's IBAN as spending", () => {
    const ctx = { ...emptyCtx, householdIbans: new Set(["UA213223130000026007233566001"]) };
    const c = classifyBankOperation(
      { amount: -300000, description: "Переказ", mcc: 4829, counterIban: "UA213223130000026007233566001" },
      ctx
    );
    expect(c.kind).toBe("transfer");
  });

  it("treats jar top-ups and buying currency as savings", () => {
    expect(
      classifyBankOperation({ amount: -200000, description: "На банку «Відпустка»", mcc: 4829 }, emptyCtx).kind
    ).toBe("savings");
    const withJar = { ...emptyCtx, jarTitles: ["Відпустка"] };
    expect(classifyBankOperation({ amount: -200000, description: "Відпустка", mcc: 4829 }, withJar).kind).toBe(
      "savings"
    );
    expect(classifyBankOperation({ amount: -4100000, description: "Купівля USD", mcc: 4829 }, emptyCtx).kind).toBe(
      "savings"
    );
  });

  it("keeps a bar called 'Банка' a bar", () => {
    const c = classifyBankOperation({ amount: -30000, description: "Бар Банка", mcc: 5813 }, emptyCtx);
    expect(c).toMatchObject({ kind: "expense", category: "fun_food" });
  });

  it("counts ATM withdrawals as cash and a cash deposit as its refund", () => {
    expect(classifyBankOperation({ amount: -100000, description: "Банкомат", mcc: 6011 }, emptyCtx)).toMatchObject({
      kind: "cash_withdrawal",
      category: "cash",
    });
    expect(classifyBankOperation({ amount: 50000, description: "Банкомат", mcc: 6011 }, emptyCtx)).toMatchObject({
      kind: "refund",
      category: "cash",
    });
  });

  it("labels payments to people and loan repayments", () => {
    expect(
      classifyBankOperation({ amount: -150000, description: "Переказ на картку", mcc: 4829 }, emptyCtx).category
    ).toBe("transfers");
    expect(
      classifyBankOperation({ amount: -249900, description: "Погашення наступного платежу", mcc: 6012 }, emptyCtx)
        .category
    ).toBe("loans");
  });

  it("applies what the household taught it before any built-in rule", () => {
    const rules = [
      rule({ id: 7, matchField: "description", matchValue: "фоп коваленко", category: "beauty" }),
      rule({ id: 8, matchField: "counter_iban", matchValue: "UA999", kind: "income", isSalary: true, label: "Salary" }),
      rule({ id: 9, matchField: "description", matchValue: "переказ: іван", kind: "transfer", category: "transfers" }),
    ];
    const ctx = { ...emptyCtx, rules };

    const beauty = classifyBankOperation({ amount: -60000, description: "ФОП Коваленко", mcc: 5999 }, ctx);
    expect(beauty).toMatchObject({ kind: "expense", category: "beauty", ruleId: 7 });
    // A refund from the same merchant stays a refund
    expect(classifyBankOperation({ amount: 60000, description: "ФОП Коваленко", mcc: 5999 }, ctx).kind).toBe("refund");

    const salary = classifyBankOperation(
      { amount: 4000000, description: "ТОВ Ромашка", mcc: 4829, counterIban: "UA999" },
      ctx
    );
    expect(salary).toMatchObject({ kind: "income", isSalary: true, ruleId: 8 });

    expect(classifyBankOperation({ amount: -100000, description: "Переказ: Іван", mcc: 4829 }, ctx).kind).toBe(
      "transfer"
    );
  });

  it("normalizes merchant names for matching", () => {
    expect(normalizeMerchant("  Сільпо   Київ ")).toBe("сільпо київ");
    expect(normalizeMerchant("Netflix *1234")).toBe("netflix");
  });
});

describe("Transfer pairs between the household's cards", () => {
  const outgoing = {
    amount: 300000,
    time: 1_000_000,
    accountRef: 1,
    mcc: 4829,
    itemName: "Переказ на картку",
    counterIban: null,
  };

  it("pairs a person-to-person payment with the same amount arriving on another card", () => {
    expect(isTransferPair(outgoing, { amount: 300000, time: 1_000_030, accountRef: 2 })).toBe(true);
  });

  it("does not pair across different amounts, the same card or a long gap", () => {
    expect(isTransferPair(outgoing, { amount: 299000, time: 1_000_030, accountRef: 2 })).toBe(false);
    expect(isTransferPair(outgoing, { amount: 300000, time: 1_000_030, accountRef: 1 })).toBe(false);
    expect(isTransferPair(outgoing, { amount: 300000, time: 1_000_000 + 3600, accountRef: 2 })).toBe(false);
  });

  it("never turns a café bill into a transfer", () => {
    const cafe = { ...outgoing, mcc: 5812, itemName: "Кафе Львів" };
    expect(isTransferPair(cafe, { amount: 300000, time: 1_000_030, accountRef: 2 })).toBe(false);
  });
});
