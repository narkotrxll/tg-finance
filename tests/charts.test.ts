import { describe, it, expect } from "vitest";
import { ChartService } from "../src/services/charts.js";
import { CategoryStat } from "../src/engine/types.js";
import { createStatsKeyboard } from "../src/bot/keyboards.js";

describe("Visual Spending Charts (ChartService)", () => {
  const sampleStats: CategoryStat[] = [
    { category: "fun_food", amountCents: 45000, percentage: 45, count: 5 },
    { category: "groceries", amountCents: 30000, percentage: 30, count: 3 },
    { category: "transport", amountCents: 15000, percentage: 15, count: 4 },
    { category: "entertainment", amountCents: 10000, percentage: 10, count: 2 },
  ];

  it("should generate a valid QuickChart URL for category statistics", () => {
    const url = ChartService.generateCategoryPieChartUrl(
      sampleStats,
      100000, // 1 000 UAH
      "UAH",
      "ru"
    );

    expect(url).toContain("https://quickchart.io/chart");
    expect(url).toContain("w=600");
    expect(url).toContain("h=450");
    expect(url).toContain("devicePixelRatio=2.0");

    // Decoded config check
    const configParam = url.split("c=")[1];
    const decodedConfig = decodeURIComponent(configParam);
    const parsed = JSON.parse(decodedConfig);

    expect(parsed.type).toBe("doughnut");
    expect(parsed.data.labels.length).toBe(4);
    expect(parsed.data.datasets[0].data).toEqual([450, 300, 150, 100]);
    expect(parsed.options.plugins.doughnutlabel).toBeDefined();
  });

  it("should aggregate categories beyond 6 into 'Other'", () => {
    const manyStats: CategoryStat[] = [
      { category: "cat1", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat2", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat3", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat4", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat5", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat6", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat7", amountCents: 10000, percentage: 10, count: 1 },
      { category: "cat8", amountCents: 10000, percentage: 10, count: 1 },
    ];

    const url = ChartService.generateCategoryPieChartUrl(manyStats, 80000, "UAH", "en");
    const configParam = url.split("c=")[1];
    const decoded = JSON.parse(decodeURIComponent(configParam));

    // Top 5 + 1 aggregated Other = 6 labels
    expect(decoded.data.labels.length).toBe(6);
    expect(decoded.data.labels[5]).toContain("Other");
    expect(decoded.data.datasets[0].data[5]).toBe(300); // 3 items of 100 = 300 UAH
  });

  it("should return empty string when stats array is empty or total is 0", () => {
    expect(ChartService.generateCategoryPieChartUrl([], 0, "UAH")).toBe("");
    expect(ChartService.generateCategoryPieChartUrl(sampleStats, 0, "UAH")).toBe("");
  });

  it("should support Ukrainian, Russian, and English center labels", () => {
    const urlUk = ChartService.generateCategoryPieChartUrl(sampleStats, 100000, "UAH", "uk");
    const decodedUk = JSON.parse(decodeURIComponent(urlUk.split("c=")[1]));
    expect(decodedUk.options.plugins.doughnutlabel.labels[1].text).toBe("ВИТРАЧЕНО");

    const urlRu = ChartService.generateCategoryPieChartUrl(sampleStats, 100000, "UAH", "ru");
    const decodedRu = JSON.parse(decodeURIComponent(urlRu.split("c=")[1]));
    expect(decodedRu.options.plugins.doughnutlabel.labels[1].text).toBe("ПОТРАЧЕНО");

    const urlEn = ChartService.generateCategoryPieChartUrl(sampleStats, 100000, "UAH", "en");
    const decodedEn = JSON.parse(decodeURIComponent(urlEn.split("c=")[1]));
    expect(decodedEn.options.plugins.doughnutlabel.labels[1].text).toBe("TOTAL SPENT");
  });

  it("should render a prominent golden segment for saved capital", () => {
    const url = ChartService.generateCategoryPieChartUrl(
      sampleStats,
      8000, // 80 UAH
      "UAH",
      "ru",
      44000 // 440 UAH saved
    );

    const configParam = url.split("c=")[1];
    const decoded = JSON.parse(decodeURIComponent(configParam));

    expect(decoded.data.labels).toContain("💎 Сэкономлено");
    expect(decoded.data.datasets[0].backgroundColor).toContain("#fbbf24");
    expect(decoded.data.datasets[0].data).toContain(440);
  });

  it("createStatsKeyboard should contain refresh and back buttons", () => {
    const kb = createStatsKeyboard("uk");
    const json = JSON.stringify(kb);
    expect(json).toContain("menu:stats");
    expect(json).toContain("menu:status");
  });
});
