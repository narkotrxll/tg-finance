// Who spent what: a two-segment bar with a 2px gap, plus a legend that carries the names and numbers.
import type { Member } from "../api";
import { memberColor, memberName } from "../context";
import { money, percent } from "../format";

export function MemberSplit(props: { members: Member[]; amounts: Record<string, number> }) {
  const rows = props.members.map((m) => ({ member: m, amount: Math.max(0, props.amounts[m.id] || 0) }));
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <div>
      {total > 0 && (
        <div class="split-bar" role="img" aria-hidden="true">
          {rows
            .filter((r) => r.amount > 0)
            .map((r) => (
              <div key={r.member.id} style={{ flexGrow: r.amount, background: memberColor(r.member) }} />
            ))}
        </div>
      )}
      <div class="legend">
        {rows.map((r) => (
          <span key={r.member.id}>
            <span class="dot" style={{ background: memberColor(r.member) }} />
            {memberName(r.member)} <b class="num">{money(r.amount)}</b>
            <span class="muted">{percent(r.amount, total)}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}
