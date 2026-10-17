// Where the money went this pay period (or the previous one).
import { useEffect, useState } from "preact/hooks";
import { api, type Stats } from "../api";
import { useApp } from "../context";
import { money, shortDate } from "../format";
import { t } from "../i18n";
import { haptic } from "../telegram";
import { DailyChart } from "../components/DailyChart";
import { MemberSplit } from "../components/MemberSplit";
import { LoadError, Skeleton } from "../components/States";

function Delta(props: { now: number; before: number }) {
  if (props.before <= 0) return null;
  const pct = Math.round(((props.now - props.before) / props.before) * 100);
  if (pct === 0) return <span class="delta muted">=</span>;
  // Spending less is the good direction; the arrow and sign carry it, not only the color
  return (
    <span class={`delta ${pct < 0 ? "good" : "bad"}`}>
      {pct < 0 ? "↓" : "↑"}
      {Math.abs(pct)}%
    </span>
  );
}

export function Analytics() {
  const app = useApp();
  const [period, setPeriod] = useState<"current" | "previous">("current");
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = () =>
    api
      .stats(period)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(setError);

  useEffect(() => {
    setData(null);
    load();
  }, [period, app.version]);

  const header = (
    <>
      <div class="screen-title">{t("tab_stats")}</div>
      <div class="segmented" role="tablist">
        {(["current", "previous"] as const).map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={period === p}
            class={period === p ? "active" : ""}
            onClick={() => {
              haptic("select");
              setPeriod(p);
            }}
          >
            {t(p === "current" ? "period_current" : "period_previous")}
          </button>
        ))}
      </div>
    </>
  );

  if (error && !data)
    return (
      <>
        {header}
        <LoadError error={error} onRetry={load} />
      </>
    );
  if (!data)
    return (
      <>
        {header}
        <Skeleton blocks={[120, 220, 300]} />
      </>
    );

  const change =
    data.previousTotal > 0 ? Math.round(((data.total - data.previousTotal) / data.previousTotal) * 100) : null;
  const maxCategory = Math.max(1, ...data.categories.map((c) => c.amount));

  return (
    <>
      {header}

      <div class="card" style={{ marginTop: 12 }}>
        <div class="stat-label">
          {t("spent_total")} · {shortDate(data.from)} – {shortDate(data.to)}
        </div>
        <div class="hero-figure" style={{ marginTop: 6 }}>
          {money(data.total)}
        </div>
        {change !== null && (
          <div class={`small ${change < 0 ? "good" : change > 0 ? "bad" : "muted"}`} style={{ marginTop: 6 }}>
            {change < 0 ? "↓ " : change > 0 ? "↑ " : ""}
            {change < 0
              ? t("vs_previous_less", { pct: -change })
              : change > 0
                ? t("vs_previous_more", { pct: change })
                : t("vs_previous_same")}
          </div>
        )}
        {data.savedByDeclining > 0 && (
          <div class="small muted" style={{ marginTop: 8 }}>
            💎 {t("saved_by_declining", { amount: money(data.savedByDeclining) })}
          </div>
        )}
      </div>

      {data.total === 0 ? (
        <div class="card empty" style={{ marginTop: 12 }}>
          {t("no_data")}
        </div>
      ) : (
        <>
          {app.boot.members.length > 1 && (
            <>
              <div class="section-title">{t("who_spent")}</div>
              <div class="card">
                <MemberSplit members={app.boot.members} amounts={data.byMember} />
              </div>
            </>
          )}

          <div class="section-title">{t("by_day")}</div>
          <div class="card">
            <DailyChart data={data.daily} limit={data.dailyLimit} />
          </div>

          <div class="section-title">{t("by_category")}</div>
          <div class="card flush">
            {data.categories.map((c) => (
              <button
                class="rank-row"
                key={c.key}
                onClick={() => (c.key === "bills" ? app.goTo("plans") : app.goTo("ops", { category: c.key }))}
              >
                <div class="top">
                  <span style={{ width: 24, textAlign: "center", fontSize: 18 }}>{c.icon}</span>
                  <span class="grow" style={{ flex: 1, minWidth: 0 }}>
                    {c.title}
                    <span class="muted small"> · {c.share}%</span>
                  </span>
                  <b class="num">{money(c.amount)}</b>
                  <Delta now={c.amount} before={c.previous} />
                </div>
                <div class="bar-track">
                  <div style={{ width: `${(c.amount / maxCategory) * 100}%` }} />
                </div>
              </button>
            ))}
          </div>

          {data.topMerchants.length > 0 && (
            <>
              <div class="section-title">{t("top_merchants")}</div>
              <div class="card flush">
                {data.topMerchants.map((m, i) => (
                  <div class="row" key={m.title}>
                    <span class="muted num" style={{ width: 20 }}>
                      {i + 1}
                    </span>
                    <span class="grow">
                      <div class="title">{m.title}</div>
                      <div class="subtitle">{t("times", { n: m.count })}</div>
                    </span>
                    <span class="amount">{money(m.amount)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
