// Everyday spending per day: one hue, a reference line for the daily limit, tap a day for details.
import { useEffect, useRef, useState } from "preact/hooks";
import { compactMoney, longDate, money } from "../format";
import { t } from "../i18n";

interface Point {
  date: string; // YYYY-MM-DD
  amount: number;
}

function niceCeil(value: number): number {
  if (value <= 0) return 100;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (value <= step * exp) return step * exp;
  }
  return 10 * exp;
}

/** Column with a 4px rounded top and a square base. */
function columnPath(x: number, y: number, w: number, base: number): string {
  const r = Math.min(4, w / 2, base - y);
  if (base - y <= 0) return "";
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}

const parseDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export function DailyChart(props: { data: Point[]; limit: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [selected, setSelected] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const data = props.data;
  const limit = props.limit && props.limit > 0 ? props.limit : null;
  const height = 168;
  const left = 52;
  const right = 4;
  const top = 10;
  const bottom = 22;
  const plotW = width - left - right;
  const base = height - bottom;
  const max = niceCeil(Math.max(...data.map((d) => d.amount), limit ?? 0));
  const yOf = (v: number) => base - (Math.max(0, v) / max) * (base - top);
  const band = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.max(2, Math.min(24, band - 2));
  const ticks = [0, max / 2, max];
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));

  const pick = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect();
    const i = Math.floor((clientX - rect.left - left) / band);
    setSelected(i >= 0 && i < data.length ? i : null);
  };

  const current = selected !== null ? data[selected] : null;

  return (
    <div ref={box}>
      <div class="chart-tooltip" aria-live="polite">
        {current ? (
          <>
            <div class="small muted">{longDate(parseDay(current.date))}</div>
            <b>{money(current.amount)}</b>
            {limit && current.amount > limit && (
              <span class="small bad"> · {t("over_by", { amount: money(current.amount - limit) })}</span>
            )}
          </>
        ) : (
          <div class="small muted">{t("by_day_hint")}</div>
        )}
      </div>

      {asTable ? (
        <table class="small num" style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            {data
              .filter((d) => d.amount !== 0)
              .map((d) => (
                <tr key={d.date}>
                  <td style={{ padding: "4px 0" }}>{longDate(parseDay(d.date))}</td>
                  <td style={{ textAlign: "right" }}>{money(d.amount)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      ) : (
        <svg
          class="chart"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={t("by_day")}
          onPointerDown={(e) => pick(e.clientX)}
          onPointerMove={(e) => e.buttons > 0 && pick(e.clientX)}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={left} x2={width - right} y1={yOf(v)} y2={yOf(v)} stroke="var(--grid)" stroke-width="1" />
              <text x={left - 6} y={yOf(v) + 4} text-anchor="end">
                {compactMoney(v)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = left + i * band + (band - barW) / 2;
            const dim = selected !== null && selected !== i;
            return (
              <g key={d.date}>
                <path d={columnPath(x, yOf(d.amount), barW, base)} fill="var(--series-1)" opacity={dim ? 0.35 : 1} />
                {(i % labelEvery === 0 || i === data.length - 1) && (
                  <text x={left + i * band + band / 2} y={height - 6} text-anchor="middle">
                    {parseDay(d.date).getDate()}
                  </text>
                )}
              </g>
            );
          })}
          {limit && (
            <g>
              <line
                x1={left}
                x2={width - right}
                y1={yOf(limit)}
                y2={yOf(limit)}
                stroke="var(--text)"
                stroke-width="1"
                opacity="0.55"
              />
              <text x={width - right} y={yOf(limit) - 5} text-anchor="end" class="halo" style={{ fill: "var(--text)" }}>
                {t("limit_line", { amount: money(limit) })}
              </text>
            </g>
          )}
        </svg>
      )}
      <div style={{ textAlign: "right", marginTop: 4 }}>
        <button class="small" style={{ color: "var(--link)" }} onClick={() => setAsTable(!asTable)}>
          {asTable ? t("chart_view") : t("table_view")}
        </button>
      </div>
    </div>
  );
}
