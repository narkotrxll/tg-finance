import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { CLASSIFIER_VERSION, reclassifyBankHistory } from "@bublik/core/db/reclassify.js";
import { classifyBankOperation, type ClassifierContext } from "@bublik/core/services/bank_classifier.js";
import { merchantCategory } from "@bublik/core/services/merchant_categories.js";

const emptyCtx: ClassifierContext = { householdIbans: new Set(), jarTitles: [], rules: [] };

describe("Merchant categories", () => {
  it("finds a brand only at the start of a word", () => {
    expect(merchantCategory(0, "EVA")).toBe("beauty");
    expect(merchantCategory(5499, "magaLeva74")).toBe("groceries");
    expect(merchantCategory(0, "Від: Reva Valerii")).toBe("general");
    expect(merchantCategory(0, "Київводоканал")).toBe("housing_utilities");
    expect(merchantCategory(0, "Вогник")).toBe("general");
  });

  it("knows the shops and services that used to land in Other", () => {
    expect(merchantCategory(0, "Аврора")).toBe("home");
    expect(merchantCategory(5310, "Аврора")).toBe("home");
    expect(merchantCategory(5942, "КСД")).toBe("entertainment");
    expect(merchantCategory(0, "PlayStation")).toBe("entertainment");
    expect(merchantCategory(5817, "Telegram")).toBe("subscriptions");
    expect(merchantCategory(5818, "Apple")).toBe("subscriptions");
    expect(merchantCategory(5817, "Google")).toBe("subscriptions");
    expect(merchantCategory(5734, "Claude")).toBe("subscriptions");
    expect(merchantCategory(5734, "OpenAI")).toBe("subscriptions");
    expect(merchantCategory(8999, "Нова пошта")).toBe("shopping");
    expect(merchantCategory(5262, "prom.ua")).toBe("shopping");
    expect(merchantCategory(742, "VETERINARNAAPTEKA")).toBe("pets");
  });

  it("keeps the brand before the code and food before the taxi", () => {
    expect(merchantCategory(6012, "Bolt Food")).toBe("fun_food");
    expect(merchantCategory(4121, "Bolt")).toBe("transport");
    expect(merchantCategory(5732, "Rozetka")).toBe("electronics");
    expect(merchantCategory(1234, "")).toBe("general");
  });
});

describe("Bank operations the old classifier got wrong", () => {
  it("takes money from a person for income, whatever code the bank put on it", () => {
    expect(
      classifyBankOperation({ amount: 50000, description: "Від: Reva Valerii", mcc: 6012 }, emptyCtx)
    ).toMatchObject({ kind: "income", category: "income" });
    // A shop's refund is still a refund
    expect(classifyBankOperation({ amount: 45000, description: "Сільпо", mcc: 5411 }, emptyCtx).kind).toBe("refund");
    expect(classifyBankOperation({ amount: 45000, description: "Повернення коштів", mcc: 6012 }, emptyCtx).kind).toBe(
      "refund"
    );
  });

  it("puts a monthly installment payment in loans", () => {
    expect(
      classifyBankOperation({ amount: -97042, description: "Щомісячний платіж", mcc: 4829 }, emptyCtx).category
    ).toBe("loans");
  });
});

describe("Reclassifying stored bank operations", () => {
  function database() {
    const sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    sqlite.exec(`
      INSERT INTO financial_profile (user_id, monthly_income, updated_at) VALUES ('h', 3000000, 0);
      INSERT INTO merchant_rules (household_id, match_field, match_value, category, created_at)
        VALUES ('h', 'description', 'кава на розі', 'groceries', 0);
    `);
    sqlite.pragma("user_version = 0");
    const insert = sqlite.prepare(
      `INSERT INTO transactions (user_id, amount, item_name, category, status, created_at, source, kind, direction, mcc, rule_id, obligation_id)
       VALUES ('h', ?, ?, ?, 'approved_spent', 0, ?, ?, ?, ?, ?, ?)`
    );
    const add = (
      name: string,
      category: string,
      kind: string,
      direction: string,
      mcc: number | null,
      extra: { source?: string; ruleId?: number; obligationId?: number } = {}
    ) =>
      Number(
        insert.run(
          10000,
          name,
          category,
          extra.source ?? "monobank",
          kind,
          direction,
          mcc,
          extra.ruleId ?? null,
          extra.obligationId ?? null
        ).lastInsertRowid
      );
    return { sqlite, add };
  }
  const read = (sqlite: Database.Database, id: number) =>
    sqlite.prepare("SELECT kind, category FROM transactions WHERE id = ?").get(id);

  it("fixes what the household never touched, once", () => {
    const { sqlite, add } = database();
    const fromPerson = add("Від: Kochman Mykyta", "general", "refund", "in", 6012);
    const shop = add("magaLeva74", "beauty", "expense", "out", 5499);
    const unknown = add("Аврора", "general", "expense", "out", null);

    expect(reclassifyBankHistory(sqlite)).toBe(3);
    expect(read(sqlite, fromPerson)).toEqual({ kind: "income", category: "income" });
    expect(read(sqlite, shop)).toEqual({ kind: "expense", category: "groceries" });
    expect(read(sqlite, unknown)).toEqual({ kind: "expense", category: "home" });
    expect(sqlite.pragma("user_version", { simple: true })).toBe(CLASSIFIER_VERSION);

    sqlite.prepare("UPDATE transactions SET category = 'general' WHERE id = ?").run(unknown);
    expect(reclassifyBankHistory(sqlite)).toBe(0);
    sqlite.close();
  });

  it("leaves what the household set: rules, bills and typed operations", () => {
    const { sqlite, add } = database();
    const taught = add("Сільпо", "fun_food", "expense", "out", 5411, { ruleId: 7 });
    const ruleMatches = add("Кава на розі", "fun_food", "expense", "out", 5814);
    const bill = add("Київстар", "general", "expense", "out", 4814, { obligationId: 1 });
    const typed = add("Аврора", "general", "expense", "out", null, { source: "manual" });

    expect(reclassifyBankHistory(sqlite)).toBe(0);
    expect(read(sqlite, taught)).toEqual({ kind: "expense", category: "fun_food" });
    expect(read(sqlite, ruleMatches)).toEqual({ kind: "expense", category: "fun_food" });
    expect(read(sqlite, bill)).toEqual({ kind: "expense", category: "general" });
    expect(read(sqlite, typed)).toEqual({ kind: "expense", category: "general" });
    sqlite.close();
  });
});
