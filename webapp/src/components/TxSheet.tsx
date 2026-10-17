// Details of one operation and the ways to correct it. Every correction of a card operation is
// remembered for that merchant, so it only has to be done once.
import { useEffect, useState } from "preact/hooks";
import { api, type ObligationRef, type Tx } from "../api";
import { categoryOf, memberName, memberOf, useApp } from "../context";
import { longDate, money, time } from "../format";
import { t, type TextKey } from "../i18n";
import { confirmAction, haptic } from "../telegram";
import { Avatar } from "./Avatar";
import { Sheet } from "./Sheet";

function kindKey(tx: Tx): TextKey {
  if (tx.isSalary) return "kind_salary";
  return `kind_${tx.kind}` as TextKey;
}

export function TxSheet(props: { tx: Tx | number; onClose: () => void }) {
  const app = useApp();
  const [tx, setTx] = useState<Tx | null>(typeof props.tx === "number" ? null : props.tx);
  const [obligations, setObligations] = useState<ObligationRef[]>([]);
  const [busy, setBusy] = useState(false);
  const id = typeof props.tx === "number" ? props.tx : props.tx.id;

  useEffect(() => {
    api
      .transaction(id)
      .then((res) => {
        setTx(res.tx);
        setObligations(res.obligations);
      })
      .catch(() => props.onClose());
  }, [id]);

  if (!tx) return null;

  const bank = tx.source === "monobank";
  const member = memberOf(app.boot, tx.memberId);
  const incoming = tx.direction === "in";
  const isSpending = tx.kind === "expense" || tx.kind === "refund";
  const category = categoryOf(app.boot, tx.kind === "cash_withdrawal" ? "cash" : tx.category);

  const update = async (
    body: Record<string, unknown>,
    message: (affected: number, link: { becameVariable: boolean; alsoLinked: number } | null) => string
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.updateTx(tx.id, body);
      setTx(res.tx);
      haptic("success");
      app.toast(message(res.affected, res.link));
      app.changed();
    } catch {
      haptic("error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmAction(t("delete_confirm")))) return;
    await api.deleteTx(tx.id);
    haptic("success");
    app.toast(t("deleted"));
    app.changed();
    props.onClose();
  };

  return (
    <Sheet title={t(kindKey(tx))} onClose={props.onClose}>
      <div class="card hero" style={{ paddingTop: 16 }}>
        <span class="icon-bubble" style={{ width: 56, height: 56, fontSize: 28, borderRadius: 16 }}>
          {tx.isSalary ? "💼" : category.icon}
        </span>
        <div class={`hero-figure${incoming ? " good" : ""}`} style={{ fontSize: 36, marginTop: 12 }}>
          {money(incoming ? tx.amount : -tx.amount, { sign: incoming, exact: true })}
        </div>
        <div class="hero-caption" style={{ textAlign: "center" }}>
          {tx.title}
          {tx.isHold && <span class="badge">{t("hold")}</span>}
        </div>
      </div>

      <div class="card flush" style={{ marginTop: 12 }}>
        <div class="row">
          <span class="grow muted">{t("date")}</span>
          <span>
            {longDate(tx.date)}, {time(tx.date)}
          </span>
        </div>
        {member && (
          <div class="row">
            <span class="grow muted">{t("paid_by")}</span>
            <Avatar member={member} />
            <span>{memberName(member)}</span>
          </div>
        )}
        <div class="row">
          <span class="grow muted">{t("card")}</span>
          <span>{bank ? tx.card : t("manual")}</span>
        </div>
        {tx.obligationId && (
          <div class="row">
            <span class="grow muted">{t("bill_link")}</span>
            <span class="side">
              <span>📌 {obligations.find((o) => o.id === tx.obligationId)?.name}</span>
              {bank && (
                <button
                  class="link-btn"
                  disabled={busy}
                  onClick={() => update({ obligationId: null }, () => t("unlinked_bill"))}
                >
                  {t("unlink_bill")}
                </button>
              )}
            </span>
          </div>
        )}
      </div>

      {/* Category: for purchases and refunds */}
      {isSpending && (
        <>
          <div class="section-title">{t("change_category")}</div>
          <div class="category-grid">
            {app.boot.pickableCategories.map((key) => {
              const c = categoryOf(app.boot, key);
              return (
                <button
                  key={key}
                  class={tx.category === key ? "active" : ""}
                  disabled={busy}
                  onClick={() =>
                    update({ category: key }, (n) =>
                      bank
                        ? n > 1
                          ? t("category_remembered_n", { title: tx.title, n })
                          : t("category_remembered", { title: tx.title })
                        : t("saved")
                    )
                  }
                >
                  <span>{c.icon}</span>
                  <span>{c.title}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Salary: teaches the budget the day and the amount of the next one */}
      {bank && tx.kind === "income" && (
        <div class="card" style={{ marginTop: 16 }}>
          <button
            class="row"
            style={{ padding: 0, minHeight: 0 }}
            disabled={busy}
            onClick={() => update({ salary: !tx.isSalary }, () => t(tx.isSalary ? "salary_off" : "salary_on"))}
          >
            <span class="grow">💼 {t("salary_toggle")}</span>
            <span class={`switch${tx.isSalary ? " on" : ""}`} role="switch" aria-checked={tx.isSalary} />
          </button>
        </div>
      )}

      {/* Not spending / back to spending */}
      {bank && (
        <>
          <div class="section-title">{isSpending || tx.kind === "income" ? t("is_it_spending") : t("type")}</div>
          <div class="card flush">
            {tx.kind !== "transfer" && (
              <button class="row" disabled={busy} onClick={() => update({ kind: "transfer" }, () => t("saved"))}>
                <span class="icon-bubble">🔁</span>
                <span class="grow">{t("mark_transfer")}</span>
              </button>
            )}
            {tx.kind !== "savings" && (
              <button class="row" disabled={busy} onClick={() => update({ kind: "savings" }, () => t("saved"))}>
                <span class="icon-bubble">🫙</span>
                <span class="grow">{t("mark_savings")}</span>
              </button>
            )}
            {(tx.kind === "transfer" || tx.kind === "savings" || tx.kind === "cash_withdrawal") && (
              <button
                class="row"
                disabled={busy}
                onClick={() => update({ kind: incoming ? "income" : "expense" }, () => t("saved"))}
              >
                <span class="icon-bubble">{incoming ? "💰" : "💸"}</span>
                <span class="grow">{t(incoming ? "mark_income" : "mark_expense")}</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* Which fixed bill this payment covers */}
      {bank && tx.kind === "expense" && !tx.obligationId && obligations.length > 0 && (
        <>
          <div class="section-title">{t("link_bill")}</div>
          <div class="card flush">
            {obligations.map((o) => (
              <button
                key={o.id}
                class="row"
                disabled={busy}
                onClick={() =>
                  update({ obligationId: o.id }, (_, link) =>
                    [
                      t(link?.becameVariable ? "linked_bill_variable" : "linked_bill", { name: o.name }),
                      link?.alsoLinked ? t("linked_bill_history", { n: link.alsoLinked }) : "",
                    ]
                      .filter(Boolean)
                      .join(" ")
                  )
                }
              >
                <span class="icon-bubble">📌</span>
                <span class="grow">{o.name}</span>
                <span class="muted num">{money(o.amount)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {!bank && tx.status !== "cancelled_mistake" && (
        <button class="btn danger block" style={{ marginTop: 20 }} onClick={remove}>
          {t("delete_entry")}
        </button>
      )}
    </Sheet>
  );
}
