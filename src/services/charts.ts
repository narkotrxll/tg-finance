import { CategoryStat } from "../engine/types.js";
import { FinanceEngine } from "../engine/finance.js";
import { SupportedLanguage, t } from "../i18n/translations.js";

export class ChartService {
  /**
   * Generates a QuickChart URL for a modern, high-res dark-mode doughnut chart.
   * Renders in pure Chart.js v4 via QuickChart API without any native dependencies.
   * Highlights spending categories alongside a prestigious '💎 Saved Capital' segment.
   */
  public static generateCategoryPieChartUrl(
    stats: CategoryStat[],
    totalSpentCents: number,
    currency = "UAH",
    lang: SupportedLanguage = "ru",
    savedCapitalCents = 0
  ): string {
    const hasSpending = stats.length > 0 && totalSpentCents > 0;
    const hasSavings = savedCapitalCents > 0;

    if (!hasSpending && !hasSavings) return "";

    // Limit spending to top 5 categories so we have room for 'Saved' and 'Other'
    const topStats = stats.slice(0, 5);
    const otherStats = stats.slice(5);
    const otherAmount = otherStats.reduce((acc, s) => acc + s.amountCents, 0);

    const labels: string[] = [];
    const dataValues: number[] = [];
    const colors: string[] = [];

    // Distinct expense palette (emerald, indigo, rose, cyan, violet, pink, slate)
    const expensePalette = [
      "#10b981", // emerald
      "#6366f1", // indigo
      "#f43f5e", // rose
      "#06b6d4", // cyan
      "#8b5cf6", // violet
      "#ec4899", // pink
      "#64748b", // slate
    ];

    let colorIdx = 0;
    for (const item of topStats) {
      const meta = FinanceEngine.getCategoryMeta(item.category, lang);
      labels.push(`${meta.icon} ${meta.title}`);
      dataValues.push(Math.round(item.amountCents / 100));
      colors.push(expensePalette[colorIdx % expensePalette.length]);
      colorIdx++;
    }

    if (otherAmount > 0) {
      labels.push(t(lang, "chart_other"));
      dataValues.push(Math.round(otherAmount / 100));
      colors.push("#64748b");
    }

    // PRESTIGIOUS SAVED CAPITAL SEGMENT (Golden Amber Glow)
    if (hasSavings) {
      const savedMeta = FinanceEngine.getCategoryMeta("saved", lang);
      labels.push(`${savedMeta.icon} ${savedMeta.title}`);
      dataValues.push(Math.round(savedCapitalCents / 100));
      colors.push("#fbbf24"); // Glowing golden amber
    }

    const formattedTotal = FinanceEngine.formatCents(totalSpentCents, currency);
    const centerTitle = t(lang, "chart_total_spent");

    const chartConfig = {
      type: "doughnut",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            backgroundColor: colors,
            borderWidth: 2,
            borderColor: "#1e1e2e",
            hoverOffset: 6,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "68%",
        plugins: {
          legend: {
            position: "bottom",
            labels: {
              color: "#cdd6f4",
              font: {
                size: 13,
                family: "system-ui, -apple-system, sans-serif",
                weight: "bold",
              },
              boxWidth: 14,
              boxHeight: 14,
              padding: 12,
            },
          },
          doughnutlabel: {
            labels: [
              {
                text: formattedTotal,
                font: {
                  size: 22,
                  weight: "bold",
                  family: "system-ui, -apple-system, sans-serif",
                },
                color: "#ffffff",
              },
              {
                text: centerTitle.toUpperCase(),
                font: {
                  size: 12,
                  weight: "bold",
                  family: "system-ui, -apple-system, sans-serif",
                },
                color: "#a6adc8",
              },
            ],
          },
        },
      },
    };

    const encodedConfig = encodeURIComponent(JSON.stringify(chartConfig));
    return `https://quickchart.io/chart?w=600&h=450&bkg=%231e1e2e&devicePixelRatio=2.0&c=${encodedConfig}`;
  }
}
