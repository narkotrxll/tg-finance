import { describe, it, expect } from "vitest";
import { fallbackParseExpense } from "../src/llm/parser.js";

describe("LLM Entity & Intent Parser: Fallback Parsing", () => {
  it("should parse simple expense pattern: 'суши на 500 грн'", () => {
    const result = fallbackParseExpense("суши на 500 грн");
    expect(result).not.toBeNull();
    expect(result?.isExpense).toBe(true);
    expect(result?.amountCents).toBe(50000);
    expect(result?.currency).toBe("UAH");
    expect(result?.item.toLowerCase()).toContain("суши");
    expect(result?.category).toBe("fun_food");
  });

  it("should parse expense with action verb: 'купил кофе 80'", () => {
    const result = fallbackParseExpense("купил кофе 80");
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(8000);
    expect(result?.item.toLowerCase()).toBe("кофе");
    expect(result?.category).toBe("fun_food");
  });

  it("should parse big impulse request: 'хочу кроссовки за 3500 грн'", () => {
    const result = fallbackParseExpense("хочу кроссовки за 3500 грн");
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(350000);
    expect(result?.item.toLowerCase()).toBe("кроссовки");
    expect(result?.category).toBe("clothes");
  });

  it("should parse transport and foreign currency: '$45 taxi'", () => {
    const result = fallbackParseExpense("$45 taxi");
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(4500);
    expect(result?.currency).toBe("USD");
    expect(result?.category).toBe("transport");
  });

  it("should parse decimal amounts: 'обед 120.50 uah'", () => {
    const result = fallbackParseExpense("обед 120.50 uah");
    expect(result).not.toBeNull();
    expect(result?.amountCents).toBe(12050);
  });

  it("should categorize specific food treats as fun_food", () => {
    const iceCream = fallbackParseExpense("мороженое 80");
    expect(iceCream).not.toBeNull();
    expect(iceCream?.amountCents).toBe(8000);
    expect(iceCream?.category).toBe("fun_food");

    const shawarma = fallbackParseExpense("шаурма 160");
    expect(shawarma).not.toBeNull();
    expect(shawarma?.category).toBe("fun_food");

    const coffee = fallbackParseExpense("кофе 65");
    expect(coffee?.category).toBe("fun_food");
  });

  it("should distinguish groceries from treats", () => {
    const groceries = fallbackParseExpense("продукты 1200");
    expect(groceries?.category).toBe("groceries");

    const breadMilk = fallbackParseExpense("хлеб и молоко 90");
    expect(breadMilk?.category).toBe("groceries");
  });

  it("should categorize tech, beauty, home, and health", () => {
    const tech = fallbackParseExpense("наушники 2500");
    expect(tech?.category).toBe("electronics");

    const haircut = fallbackParseExpense("стрижка 400");
    expect(haircut?.category).toBe("beauty");

    const homeClean = fallbackParseExpense("стиральный порошок 250");
    expect(homeClean?.category).toBe("home");

    const pharmacy = fallbackParseExpense("аптека лекарства 350");
    expect(pharmacy?.category).toBe("health");
  });

  it("should return null for bot commands or non-expense messages", () => {
    expect(fallbackParseExpense("/status")).toBeNull();
    expect(fallbackParseExpense("/help")).toBeNull();
    expect(fallbackParseExpense("привет как дела")).toBeNull();
    expect(fallbackParseExpense("")).toBeNull();
  });
});
