// Fixed bills of the month and savings goals (optionally following a Monobank jar).
import { useEffect, useState } from "preact/hooks";
import { api, type Bill, type Plans as PlansData } from "../api";
import { useApp } from "../context";
import { longDate, money, percent } from "../format";
import { t } from "../i18n";
import { confirmAction, haptic } from "../telegram";
import { LoadError, Skeleton } from "../components/States";
import { Sheet } from "../components/Sheet";

const BILL_ICONS: Record<string, string> = { debt: "💳", housing: "🏠", utilities: "💡", sub: "📺" };

function parseMoney(text: string): number {
  const value = parseFloat(text.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

/** What is still to pay this month: the rest of a variable bill, the whole fixed one. */
function billRest(b: Bill): number {
  return b.variable ? Math.max(0, b.amount - b.paidAmount) : b.amount;
}

function BillSheet(props: { bill: Bill; onClose: () => void }) {
  const app = useApp();
  const [variable, setVariable] = useState(props.bill.variable);
  const b = props.bill;

  const toggle = async () => {
    const next = !variable;
    setVariable(next);
    haptic("select");
    await api.setBillMode(b.id, next ? "variable" : "fixed");
    app.changed();
  };

  const markPaid = async () => {
    await api.billPaid(b.id);
    haptic("success");
    app.toast(t("marked_paid"));
    app.changed();
    props.onClose();
  };

  return (
    <Sheet title={b.name} onClose={props.onClose}>
      <div class="card">
        <div class="stat-value">{variable ? t("bill_expected", { amount: money(b.amount) }) : money(b.amount)}</div>
        <div class="stat-sub">{longDate(b.nextDate)}</div>
        {b.paidAmount > 0 && (
          <div class="stat-sub">{t("bill_paid_of", { paid: money(b.paidAmount), amount: money(b.amount) })}</div>
        )}
        {variable && b.typedAmount !== b.amount && (
          <div class="stat-sub">{t("bill_typed", { amount: money(b.typedAmount) })}</div>
        )}
      </div>

      {b.source !== "credit_limit" && (
        <>
          <div class="card" style={{ marginTop: 12 }}>
            <button class="row" style={{ padding: 0, minHeight: 0 }} onClick={toggle}>
              <span class="grow">{t("bill_variable")}</span>
              <span class={`switch${variable ? " on" : ""}`} role="switch" aria-checked={variable} />
            </button>
            <div class="small muted" style={{ marginTop: 8 }}>
              {t("bill_variable_hint")}
            </div>
          </div>
          <p class="small muted" style={{ margin: "12px 4px" }}>
            {b.learnedMerchants > 0 ? t("bill_merchants", { n: b.learnedMerchants }) + ". " : ""}
            {t("bill_how_to_link")}
          </p>
          {b.paidThisMonth === false && (
            <button class="btn secondary block" onClick={markPaid}>
              {t("bill_mark_month_paid")}
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}

function GoalSheet(props: { plans: PlansData; goalId: number | null; onClose: () => void }) {
  const app = useApp();
  const goal = props.plans.goals.find((g) => g.id === props.goalId) ?? null;
  const [name, setName] = useState(goal?.name ?? "");
  const [target, setTarget] = useState(goal ? String(goal.target / 100) : "");
  const [deposit, setDeposit] = useState("");
  const [jarId, setJarId] = useState<number | null>(goal?.jarId ?? null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
      haptic("success");
      app.toast(t("saved"));
      app.changed();
      props.onClose();
    } catch {
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const jarPicker = props.plans.jars.length > 0 && (
    <div class="field">
      <span>{t("jar")}</span>
      <div class="chips" style={{ margin: 0, padding: 0, flexWrap: "wrap" }}>
        <button type="button" class={`chip${jarId === null ? " active" : ""}`} onClick={() => setJarId(null)}>
          {t("no_jar")}
        </button>
        {props.plans.jars.map((j) => (
          <button
            type="button"
            key={j.id}
            class={`chip${jarId === j.id ? " active" : ""}`}
            onClick={() => setJarId(j.id)}
          >
            🫙 {j.name}
          </button>
        ))}
      </div>
    </div>
  );

  if (!goal) {
    return (
      <Sheet title={t("new_goal")} onClose={props.onClose}>
        <label class="field">
          <span>{t("goal_name")}</span>
          <input value={name} maxLength={60} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
        </label>
        <label class="field">
          <span>{t("goal_target")}</span>
          <input inputMode="decimal" value={target} onInput={(e) => setTarget((e.target as HTMLInputElement).value)} />
        </label>
        {jarPicker}
        <button
          class="btn block"
          disabled={!name.trim() || !parseMoney(target) || busy}
          onClick={() => run(() => api.createGoal({ name: name.trim(), target: parseMoney(target), jarId }))}
        >
          {t("create")}
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet title={goal.name} onClose={props.onClose}>
      {jarPicker}
      {jarPicker && jarId !== goal.jarId && (
        <button class="btn block" disabled={busy} onClick={() => run(() => api.updateGoal(goal.id, { jarId }))}>
          {t("save")}
        </button>
      )}
      {!goal.jarId && (
        <div class="field" style={{ marginTop: 16 }}>
          <span>{t("deposit")}</span>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              inputMode="decimal"
              value={deposit}
              style={{ flex: 1, height: 44, border: 0, borderRadius: 12, background: "var(--fill)", padding: "0 14px" }}
              onInput={(e) => setDeposit((e.target as HTMLInputElement).value)}
            />
            <button
              class="btn"
              disabled={!parseMoney(deposit) || busy}
              onClick={() => run(() => api.updateGoal(goal.id, { deposit: parseMoney(deposit) }))}
            >
              {t("deposit")}
            </button>
          </div>
        </div>
      )}
      <button
        class="btn danger block"
        style={{ marginTop: 16 }}
        onClick={async () => {
          if (await confirmAction(t("delete_goal_confirm", { name: goal.name }))) run(() => api.deleteGoal(goal.id));
        }}
      >
        {t("delete_entry")}
      </button>
    </Sheet>
  );
}

export function Plans() {
  const app = useApp();
  const [data, setData] = useState<PlansData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [goalSheet, setGoalSheet] = useState<number | null | undefined>(undefined);
  const [billSheet, setBillSheet] = useState<number | null>(null);

  const load = () =>
    api
      .plans()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(setError);

  useEffect(() => {
    load();
  }, [app.version]);

  if (error && !data) return <LoadError error={error} onRetry={load} />;
  if (!data) return <Skeleton blocks={[220, 220]} />;

  const due = data.bills.filter((b) => b.paidThisMonth === false);
  const paid = data.bills.filter((b) => b.paidThisMonth !== false);

  const markPaid = async (id: number) => {
    await api.billPaid(id);
    haptic("success");
    app.toast(t("marked_paid"));
    app.changed();
  };

  return (
    <>
      <div class="screen-title">{t("tab_plans")}</div>

      {data.bills.length === 0 ? (
        <div class="card empty">{t("no_bills")}</div>
      ) : (
        <>
          {due.length > 0 && (
            <>
              <div class="section-title">
                <span>{t("bills_due")}</span>
                <span class="num">{money(due.reduce((sum, b) => sum + billRest(b), 0))}</span>
              </div>
              <div class="card flush">
                {due.map((b) => (
                  <button class="row" key={b.id} onClick={() => setBillSheet(b.id)}>
                    <span class="icon-bubble">{BILL_ICONS[b.category] || "📌"}</span>
                    <span class="grow">
                      <div class="title">{b.name}</div>
                      <div class={`subtitle${b.overdue ? " bad" : ""}`}>
                        {b.variable && b.paidAmount > 0
                          ? t("bill_paid_short", { paid: money(b.paidAmount) })
                          : b.overdue
                            ? t("bill_overdue")
                            : longDate(b.nextDate)}
                      </div>
                    </span>
                    <span class="side">
                      <span class="amount">
                        {b.variable ? t("bill_expected", { amount: money(b.amount) }) : money(b.amount)}
                      </span>
                      <span
                        class="link-btn"
                        role="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          markPaid(b.id);
                        }}
                      >
                        {t("mark_paid")}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {paid.length > 0 && (
            <>
              <div class="section-title">{t("bills_paid")}</div>
              <div class="card flush">
                {paid.map((b) => (
                  <button class="row" key={b.id} onClick={() => setBillSheet(b.id)}>
                    <span class="icon-bubble">{b.paidThisMonth === null ? BILL_ICONS[b.category] || "📌" : "✅"}</span>
                    <span class="grow">
                      <div class="title">{b.name}</div>
                      <div class="subtitle">
                        {b.paidThisMonth === null
                          ? t("bill_in_balance")
                          : t("next_payment", { date: longDate(b.nextDate) })}
                      </div>
                    </span>
                    <span class="amount muted">{money(b.variable && b.paidAmount > 0 ? b.paidAmount : b.amount)}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <div class="section-title">
        {t("goals")}
        <button onClick={() => setGoalSheet(null)}>+ {t("new_goal")}</button>
      </div>
      {data.goals.length === 0 ? (
        <div class="card empty">{t("no_goals")}</div>
      ) : (
        data.goals.map((g) => {
          const share = percent(g.current, g.target);
          return (
            <button
              class="card"
              style={{ display: "block", width: "100%", textAlign: "left" }}
              key={g.id}
              onClick={() => setGoalSheet(g.id)}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                <b>{g.name}</b>
                <span class="muted num">{share}%</span>
              </div>
              <div class="small muted" style={{ marginTop: 2 }}>
                {money(g.current)} / {money(g.target)}
                {g.jar ? ` · 🫙 ${g.jar}` : ""}
              </div>
              <div class="meter">
                <div style={{ width: `${Math.min(100, share)}%` }} />
              </div>
              <div class="small muted" style={{ marginTop: 6 }}>
                {g.current >= g.target ? t("goal_done") : t("goal_left", { amount: money(g.target - g.current) })}
              </div>
            </button>
          );
        })
      )}

      {goalSheet !== undefined && <GoalSheet plans={data} goalId={goalSheet} onClose={() => setGoalSheet(undefined)} />}
      {billSheet !== null && data.bills.some((b) => b.id === billSheet) && (
        <BillSheet bill={data.bills.find((b) => b.id === billSheet)!} onClose={() => setBillSheet(null)} />
      )}
    </>
  );
}
