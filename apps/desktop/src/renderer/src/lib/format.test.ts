import { describe, expect, it } from "vitest";
import { formatMoney, formatOperationTime } from "./format";

const nbsp = (text: string) => text.replace(/[  ]/g, " ");

describe("formatMoney", () => {
  it("drops kopecks from whole amounts and keeps them otherwise", () => {
    expect(nbsp(formatMoney(1_250_00, "UAH", "uk"))).toBe("1 250 ₴");
    expect(nbsp(formatMoney(1_124_50, "UAH", "uk"))).toBe("1 124,50 ₴");
    expect(nbsp(formatMoney(1_124_50, "UAH", "uk", true))).toBe("1 125 ₴");
  });

  it("formats English with the symbol first", () => {
    expect(formatMoney(75_00, "UAH", "en")).toBe("₴75");
  });

  it("shows negative amounts", () => {
    expect(nbsp(formatMoney(-300_00, "UAH", "uk"))).toBe("-300 ₴");
  });
});

describe("formatOperationTime", () => {
  const now = new Date(2026, 9, 17, 18, 0);

  it("shows only the time for today", () => {
    expect(formatOperationTime(new Date(2026, 9, 17, 9, 5).toISOString(), "en", now)).toBe("09:05");
  });

  it("names yesterday", () => {
    expect(formatOperationTime(new Date(2026, 9, 16, 19, 15).toISOString(), "uk", now)).toBe("учора, 19:15");
  });

  it("shows the date before that", () => {
    expect(formatOperationTime(new Date(2026, 9, 12, 10, 0).toISOString(), "en", now)).toBe("12 Oct");
  });
});
