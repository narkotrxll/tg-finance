import { Resvg } from "@resvg/resvg-js";
import { CategoryStat } from "@bublik/core/engine/types.js";
import { FinanceEngine } from "@bublik/core/engine/finance.js";
import { SupportedLanguage, t } from "@bublik/core/i18n/translations.js";

export interface ChartSegment {
  label: string;
  amountCents: number;
  color: string;
}

export interface CategoryChart {
  segments: ChartSegment[];
  centerValue: string;
  centerLabel: string;
}

// Distinct expense palette (emerald, indigo, rose, cyan, violet, pink); slate for "Other"
const EXPENSE_PALETTE = ["#10b981", "#6366f1", "#f43f5e", "#06b6d4", "#8b5cf6", "#ec4899"];
const OTHER_COLOR = "#64748b";
const SAVED_COLOR = "#fbbf24";
const BACKGROUND = "#1e1e2e";

const WIDTH = 600;
const HEIGHT = 450;
const SCALE = 2;
const FONT = "DejaVu Sans, Segoe UI, Arial, Helvetica, sans-serif";

/** Emoji need a color-emoji font that the local renderer may not have, so labels keep only text. */
function stripEmoji(text: string): string {
  return text.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "").trim();
}

/** Long category names would run past the edge of the picture. */
function shorten(text: string, max = 22): string {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}

function escapeXml(text: string): string {
  return text.replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!
  );
}

export class ChartService {
  /**
   * Segments of the spending doughnut: the top 5 categories, the rest as "Other",
   * and the money kept by declined impulse purchases as a golden segment.
   */
  public static buildCategoryChart(
    stats: CategoryStat[],
    totalSpentCents: number,
    currency = "UAH",
    lang: SupportedLanguage = "ru",
    savedCapitalCents = 0
  ): CategoryChart | null {
    const hasSpending = stats.length > 0 && totalSpentCents > 0;
    const hasSavings = savedCapitalCents > 0;
    if (!hasSpending && !hasSavings) return null;

    const segments: ChartSegment[] = [];
    const topStats = hasSpending ? stats.slice(0, 5) : [];
    const otherAmount = hasSpending ? stats.slice(5).reduce((acc, s) => acc + s.amountCents, 0) : 0;

    topStats.forEach((item, i) => {
      const meta = FinanceEngine.getCategoryMeta(item.category, lang);
      segments.push({
        label: meta.title,
        amountCents: item.amountCents,
        color: EXPENSE_PALETTE[i % EXPENSE_PALETTE.length],
      });
    });
    if (otherAmount > 0) {
      segments.push({ label: stripEmoji(t(lang, "chart_other")), amountCents: otherAmount, color: OTHER_COLOR });
    }
    if (hasSavings) {
      const savedMeta = FinanceEngine.getCategoryMeta("saved", lang);
      segments.push({ label: savedMeta.title, amountCents: savedCapitalCents, color: SAVED_COLOR });
    }

    return {
      segments: segments.filter((s) => s.amountCents > 0),
      centerValue: FinanceEngine.formatCents(totalSpentCents, currency),
      centerLabel: t(lang, "chart_total_spent").toUpperCase(),
    };
  }

  /** The doughnut as an SVG document (dark background, legend under the ring). */
  public static buildCategoryChartSvg(chart: CategoryChart): string {
    const cx = WIDTH / 2;
    const cy = 170;
    const outer = 140;
    const inner = outer * 0.68;
    const total = chart.segments.reduce((acc, s) => acc + s.amountCents, 0);

    const parts: string[] = [];
    let angle = -Math.PI / 2;
    for (const seg of chart.segments) {
      const sweep = (seg.amountCents / total) * Math.PI * 2;
      if (sweep >= Math.PI * 2 - 1e-6) {
        // A single segment is a full ring: an arc cannot start and end at the same point
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="${(outer + inner) / 2}" fill="none" stroke="${seg.color}" stroke-width="${outer - inner}"/>`
        );
      } else {
        const end = angle + sweep;
        const large = sweep > Math.PI ? 1 : 0;
        const p = (r: number, a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
        parts.push(
          `<path d="M ${p(outer, angle)} A ${outer} ${outer} 0 ${large} 1 ${p(outer, end)} L ${p(inner, end)} ` +
            `A ${inner} ${inner} 0 ${large} 0 ${p(inner, angle)} Z" fill="${seg.color}" stroke="${BACKGROUND}" stroke-width="2"/>`
        );
        angle = end;
      }
    }

    parts.push(
      `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="bold" fill="#ffffff">${escapeXml(chart.centerValue)}</text>`,
      `<text x="${cx}" y="${cy + 26}" text-anchor="middle" font-family="${FONT}" font-size="12" font-weight="bold" fill="#a6adc8">${escapeXml(chart.centerLabel)}</text>`
    );

    // Legend: two columns under the ring
    const colWidth = 260;
    const left = (WIDTH - colWidth * 2) / 2;
    chart.segments.forEach((seg, i) => {
      const x = left + (i % 2) * colWidth;
      const y = 340 + Math.floor(i / 2) * 28;
      const percent = Math.round((seg.amountCents / total) * 100);
      parts.push(
        `<rect x="${x}" y="${y - 12}" width="14" height="14" rx="3" fill="${seg.color}"/>`,
        `<text x="${x + 22}" y="${y}" font-family="${FONT}" font-size="14" font-weight="bold" fill="#cdd6f4">${escapeXml(shorten(seg.label))} · ${percent}%</text>`
      );
    });

    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">` +
      `<rect width="100%" height="100%" fill="${BACKGROUND}"/>${parts.join("")}</svg>`
    );
  }

  /**
   * Renders the spending doughnut to a PNG on this computer.
   * Nothing leaves the machine: the old version sent the amounts to an online chart service.
   */
  public static renderCategoryChartPng(
    stats: CategoryStat[],
    totalSpentCents: number,
    currency = "UAH",
    lang: SupportedLanguage = "ru",
    savedCapitalCents = 0
  ): Buffer | null {
    const chart = ChartService.buildCategoryChart(stats, totalSpentCents, currency, lang, savedCapitalCents);
    if (!chart) return null;
    const svg = ChartService.buildCategoryChartSvg(chart);
    const resvg = new Resvg(svg, {
      fitTo: { mode: "zoom", value: SCALE },
      font: { loadSystemFonts: true, defaultFontFamily: "DejaVu Sans" },
    });
    return resvg.render().asPng();
  }
}
