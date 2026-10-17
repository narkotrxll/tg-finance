import { describe, it, expect } from "vitest";
import { ChartService } from "../src/services/charts.js";
import { CategoryStat } from "@bublik/core/engine/types.js";
import { createStatsKeyboard } from "../src/bot/keyboards.js";

describe("Visual Spending Charts (ChartService)", () => {
  const sampleStats: CategoryStat[] = [
    { category: "fun_food", amountCents: 45000, percentage: 45, count: 5 },
    { category: "groceries", amountCents: 30000, percentage: 30, count: 3 },
    { category: "transport", amountCents: 15000, percentage: 15, count: 4 },
    { category: "entertainment", amountCents: 10000, percentage: 10, count: 2 },
  ];

  it("builds one segment per category with the total in the centre", () => {
    const chart = ChartService.buildCategoryChart(sampleStats, 100000, "UAH", "ru")!;
    expect(chart.segments.map((s) => s.amountCents)).toEqual([45000, 30000, 15000, 10000]);
    expect(chart.centerValue).toContain("1");
    expect(chart.centerLabel).toBe("ПОТРАЧЕНО");
  });

  it("aggregates categories beyond the top 5 into 'Other'", () => {
    const manyStats: CategoryStat[] = Array.from({ length: 8 }, (_, i) => ({
      category: `cat${i + 1}`,
      amountCents: 10000,
      percentage: 10,
      count: 1,
    }));
    const chart = ChartService.buildCategoryChart(manyStats, 80000, "UAH", "en")!;
    expect(chart.segments.length).toBe(6);
    expect(chart.segments[5].label).toContain("Other");
    expect(chart.segments[5].amountCents).toBe(30000);
  });

  it("returns nothing when there is nothing to draw", () => {
    expect(ChartService.buildCategoryChart([], 0, "UAH")).toBeNull();
    expect(ChartService.buildCategoryChart(sampleStats, 0, "UAH")).toBeNull();
    expect(ChartService.renderCategoryChartPng([], 0, "UAH")).toBeNull();
  });

  it("translates the centre label", () => {
    expect(ChartService.buildCategoryChart(sampleStats, 100000, "UAH", "uk")!.centerLabel).toBe("ВИТРАЧЕНО");
    expect(ChartService.buildCategoryChart(sampleStats, 100000, "UAH", "en")!.centerLabel).toBe("TOTAL SPENT");
  });

  it("adds a golden segment for saved capital", () => {
    const chart = ChartService.buildCategoryChart(sampleStats, 8000, "UAH", "ru", 44000)!;
    const saved = chart.segments.at(-1)!;
    expect(saved.label).toContain("Сэкономлено");
    expect(saved.color).toBe("#fbbf24");
    expect(saved.amountCents).toBe(44000);
  });

  it("escapes text in the SVG and draws a full ring for a single category", () => {
    const svg = ChartService.buildCategoryChartSvg({
      segments: [{ label: "Кафе <&>", amountCents: 100, color: "#10b981" }],
      centerValue: "1 ₴",
      centerLabel: "TOTAL",
    });
    expect(svg).toContain("Кафе &lt;&amp;&gt;");
    expect(svg).toContain("<circle");
  });

  it("renders a PNG locally, without any online chart service", () => {
    const png = ChartService.renderCategoryChartPng(sampleStats, 100000, "UAH", "ru", 5000)!;
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(png.length).toBeGreaterThan(1000);
  });

  it("createStatsKeyboard should contain refresh and back buttons", () => {
    const kb = createStatsKeyboard("uk");
    const json = JSON.stringify(kb);
    expect(json).toContain("menu:stats");
    expect(json).toContain("menu:status");
  });
});
