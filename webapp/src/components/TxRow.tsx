import type { Tx } from "../api";
import { categoryOf, memberColor, memberName, memberOf, useApp } from "../context";
import { money, time } from "../format";
import { t, type TextKey } from "../i18n";

const NOT_SPENDING = new Set(["transfer", "savings"]);

/** One operation in a list: category icon (with the payer's dot), title, details, amount. */
export function TxRow(props: { tx: Tx; showTime?: boolean }) {
  const { boot, openTx } = useApp();
  const tx = props.tx;
  const category = categoryOf(boot, tx.kind === "transfer" ? "transfers" : tx.category);
  const member = memberOf(boot, tx.memberId);
  const multiple = boot.members.length > 1;
  const incoming = tx.direction === "in";
  const muted = NOT_SPENDING.has(tx.kind);

  const label =
    tx.isSalary || tx.kind === "refund" || muted || tx.kind === "cash_withdrawal"
      ? t(tx.isSalary ? "kind_salary" : (`kind_${tx.kind}` as TextKey))
      : category.title;
  const details = [
    label,
    tx.source === "monobank" ? tx.card : t("manual"),
    props.showTime ? time(tx.date) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <button class="row" onClick={() => openTx(tx)}>
      <span class="icon-bubble" aria-hidden="true">
        {tx.isSalary ? "💼" : category.icon}
        {multiple && member && <span class="who" style={{ background: memberColor(member) }} />}
      </span>
      <span class="grow">
        <div class="title">
          {tx.title}
          {tx.isHold && <span class="badge">{t("hold")}</span>}
        </div>
        <div class="subtitle">
          {multiple && member ? `${memberName(member)} · ` : ""}
          {details}
        </div>
      </span>
      <span class={`amount${incoming && !muted ? " good" : ""}${muted ? " muted" : ""}`}>
        {money(incoming ? tx.amount : -tx.amount, { sign: incoming })}
      </span>
    </button>
  );
}
