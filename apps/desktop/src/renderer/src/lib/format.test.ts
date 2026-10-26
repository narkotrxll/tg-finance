import { describe, expect, it } from "vitest";
import { formatMoney, formatOperationTime, dayKey, formatDayHeading, niceStep, parseDay } from "./format";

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

describe("formatDayHeading", () => {
  const now = new Date(2026, 9, 26, 12, 0);
  const at = (year: number, month: number, day: number, hour = 12) => new Date(year, month, day, hour).toISOString();

  it("names today and yesterday", () => {
    expect(formatDayHeading(at(2026, 9, 26, 8), "uk", now)).toBe("Сьогодні");
    expect(formatDayHeading(at(2026, 9, 25, 23), "uk", now)).toBe("Учора");
    expect(formatDayHeading(at(2026, 9, 25), "en", now)).toBe("Yesterday");
  });

  it("shows the weekday and date before that, with the year only for other years", () => {
    expect(formatDayHeading(at(2026, 9, 24), "en", now)).toBe("Saturday 24 October");
    expect(formatDayHeading(at(2025, 11, 31), "en", now)).toBe("Wednesday, 31 December 2025");
  });

  it("groups by the local day", () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59).toISOString())).toBe("2026-01-05");
  });
});

describe("chart helpers", () => {
  it("picks a round axis step", () => {
    expect(niceStep(0)).toBe(1_00);
    expect(niceStep(2_000_00)).toBe(500_00);
    expect(niceStep(2_300_00)).toBe(1_000_00);
    expect(niceStep(1_808_43)).toBe(500_00);
    expect(niceStep(8_000_00)).toBe(2_000_00);
    expect(niceStep(9_000_00)).toBe(2_500_00);
  });

  it("reads a calendar day as that local day", () => {
    const day = parseDay("2026-03-01");
    expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()]).toEqual([2026, 2, 1, 0]);
  });
});
