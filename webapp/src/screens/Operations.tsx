// Every operation of the shared budget, grouped by day, with filters and search.
import { useEffect, useMemo, useState } from "preact/hooks";
import { api, type Tx } from "../api";
import { categoryOf, memberName, useApp, type OpsFilter } from "../context";
import { dayKey, longDate, money, weekday } from "../format";
import { t } from "../i18n";
import { haptic } from "../telegram";
import { TxRow } from "../components/TxRow";
import { LoadError, Skeleton } from "../components/States";
import { AddCashButton } from "../components/AddCashButton";

type Kind = "all" | "spending" | "income" | "other";
const PAGE = 40;

function dayTitle(key: string): string {
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === dayKey(today)) return t("today");
  if (key === dayKey(yesterday)) return t("yesterday");
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return `${longDate(date)}, ${weekday(date)}`;
}

export function Operations(props: { filter: OpsFilter; onResetFilter: () => void }) {
  const app = useApp();
  const [kind, setKind] = useState<Kind>("all");
  const [member, setMember] = useState<string>("");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [items, setItems] = useState<Tx[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const params = { filter: kind, member, q: debounced, category: props.filter.category };

  const load = (offset = 0) =>
    api
      .transactions({ ...params, offset, limit: PAGE })
      .then((res) => {
        setItems((prev) => (offset === 0 ? res.items : [...(prev || []), ...res.items]));
        setHasMore(res.items.length === PAGE);
        setError(null);
      })
      .catch(setError);

  useEffect(() => {
    load(0);
  }, [kind, member, debounced, props.filter.category, app.version]);

  const groups = useMemo(() => {
    const map = new Map<string, Tx[]>();
    for (const tx of items || []) {
      const key = dayKey(new Date(tx.date));
      map.set(key, [...(map.get(key) || []), tx]);
    }
    return [...map.entries()];
  }, [items]);

  const choose = <T,>(setter: (v: T) => void, value: T) => {
    haptic("select");
    setter(value);
  };

  const kinds: Array<[Kind, string]> = [
    ["all", t("filter_all")],
    ["spending", t("filter_spending")],
    ["income", t("filter_income")],
    ["other", t("filter_other")],
  ];

  return (
    <>
      <div class="screen-title">
        <span>{t("tab_ops")}</span>
        <AddCashButton />
      </div>
      <input
        class="search"
        type="search"
        placeholder={t("search")}
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      <div class="chips">
        {props.filter.category && (
          <button class="chip active" onClick={props.onResetFilter}>
            {categoryOf(app.boot, props.filter.category).icon}{" "}
            {t("category_filter", { name: categoryOf(app.boot, props.filter.category).title })} ✕
          </button>
        )}
        {kinds.map(([value, label]) => (
          <button key={value} class={`chip${kind === value ? " active" : ""}`} onClick={() => choose(setKind, value)}>
            {label}
          </button>
        ))}
      </div>
      {app.boot.members.length > 1 && (
        <div class="chips" style={{ marginTop: 8 }}>
          <button class={`chip${member === "" ? " active" : ""}`} onClick={() => choose(setMember, "")}>
            {t("everyone")}
          </button>
          {app.boot.members.map((m) => (
            <button
              key={m.id}
              class={`chip${member === m.id ? " active" : ""}`}
              onClick={() => choose(setMember, m.id)}
            >
              {memberName(m)}
            </button>
          ))}
        </div>
      )}

      {error && !items ? (
        <LoadError error={error} onRetry={() => load(0)} />
      ) : !items ? (
        <Skeleton blocks={[240, 240]} />
      ) : items.length === 0 ? (
        <div class="empty">{t("nothing_found")}</div>
      ) : (
        <>
          {groups.map(([key, txs]) => {
            const spent = txs.reduce((sum, tx) => sum + tx.spending, 0);
            return (
              <div key={key}>
                <div class="section-title">
                  <span>{dayTitle(key)}</span>
                  {spent !== 0 && <span class="num">{money(-spent)}</span>}
                </div>
                <div class="card flush">
                  {txs.map((tx) => (
                    <TxRow key={tx.id} tx={tx} />
                  ))}
                </div>
              </div>
            );
          })}
          {hasMore && (
            <button class="btn secondary block" style={{ marginTop: 16 }} onClick={() => load(items.length)}>
              {t("load_more")}
            </button>
          )}
        </>
      )}
    </>
  );
}
