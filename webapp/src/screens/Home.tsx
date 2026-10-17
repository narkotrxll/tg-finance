// "Today": how much can be spent, who spent what, where the money is, what is coming.
import { useEffect, useState } from "preact/hooks";
import { api, type Summary } from "../api";
import { memberColor, memberName, useApp } from "../context";
import { longDate, money } from "../format";
import { t } from "../i18n";
import { haptic } from "../telegram";
import { Ring } from "../components/Ring";
import { TxRow } from "../components/TxRow";
import { IconWarning } from "../components/icons";
import { LoadError, Skeleton } from "../components/States";
import { AddCashButton } from "../components/AddCashButton";

/** The figure must fit inside the ring: shrink long amounts. */
function heroSize(text: string): number {
  return text.length <= 6 ? 44 : text.length <= 8 ? 38 : 32;
}

export function Home() {
  const app = useApp();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = () =>
    api
      .summary()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(setError);

  useEffect(() => {
    load();
  }, [app.version]);

  if (error && !data) return <LoadError error={error} onRetry={load} />;
  if (!data) return <Skeleton blocks={[300, 96, 180]} />;

  const over = data.today.spent > data.today.limit && data.today.spent > 0;
  const staleHours = data.bank?.updatedAt
    ? Math.floor((Date.now() - new Date(data.bank.updatedAt).getTime()) / 3_600_000)
    : 0;
  const multiple = app.boot.members.length > 1;
  const bank = data.bank;

  const markPaid = async (id: number) => {
    await api.billPaid(id);
    haptic("success");
    app.toast(t("marked_paid"));
    app.changed();
  };

  return (
    <>
      <div class="screen-title">
        <span>{t("tab_home")}</span>
        <AddCashButton />
      </div>

      {staleHours >= 2 && (
        <div class="card hint-card" role="status" style={{ marginBottom: 12 }}>
          <IconWarning />
          <span class="small">{t("data_stale", { n: staleHours })}</span>
        </div>
      )}

      {/* Hero: today's limit */}
      <div class="card hero">
        <div class="ring-wrap">
          <Ring remaining={data.today.remaining} limit={data.today.limit} over={over} />
          <div class="ring-center">
            <div class="label">{t("can_spend_today")}</div>
            <div class="hero-figure" style={{ fontSize: heroSize(money(data.today.remaining)) }}>
              {money(data.today.remaining)}
            </div>
            <div class="hero-caption">{t("of_limit", { limit: money(data.today.limit) })}</div>
          </div>
        </div>
        {over ? (
          <div class="hero-status bad" role="status">
            <IconWarning />
            {t("over_limit", { amount: money(data.today.spent - data.today.limit) })}
          </div>
        ) : (
          data.today.limit === 0 &&
          (data.period.shortfall > 0 ? (
            <div class="hero-status bad" role="status">
              <IconWarning />
              {t("limit_short", { amount: money(data.period.shortfall) })}
            </div>
          ) : (
            <div class="hero-status muted">{t("limit_zero")}</div>
          ))
        )}
        {data.streak > 0 && (
          <div class="small muted" style={{ marginTop: 10 }}>
            {t("streak", { n: data.streak })}
          </div>
        )}
        {multiple ? (
          <div class="members-split">
            {app.boot.members.map((m) => (
              <span class="member-chip" key={m.id}>
                <span class="dot" style={{ background: memberColor(m) }} />
                {memberName(m)} <b>{money(data.today.byMember[m.id] || 0)}</b>
              </span>
            ))}
          </div>
        ) : (
          <div class="hero-caption">
            {t("spent_today")}: {money(data.today.spent)}
          </div>
        )}
      </div>

      {/* Until the next income, and the week */}
      <div class="grid-2">
        <div class="card">
          <div class="stat-label">{t("until_payday")}</div>
          <div class="stat-value">{t("days", { n: data.until.days })}</div>
          <div class="stat-sub">{longDate(data.until.date)}</div>
          {data.until.label && <div class="stat-sub">{data.until.label}</div>}
        </div>
        <div class="card">
          <div class="stat-label">{t("week")}</div>
          <div class="stat-value">{money(data.week.spent)}</div>
          <div class="stat-sub">{t("week_of", { limit: money(data.week.limit) })}</div>
          <div class={`meter${data.week.spent > data.week.limit ? " over" : ""}`}>
            <div
              style={{
                width: `${Math.min(100, data.week.limit > 0 ? (data.week.spent / data.week.limit) * 100 : 0)}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Where the daily limit comes from */}
      <div class="section-title">{bank ? t("money_title") : t("income_mode_title")}</div>
      <div class="card">
        {bank ? (
          <>
            <div class="receipt-line">
              <span>{t("on_cards")}</span>
              <b>{money(bank.onCards)}</b>
            </div>
            {bank.reservedBills > 0 && (
              <div class="receipt-line">
                <span class="muted">{t("reserved_bills")}</span>
                <span>{money(-bank.reservedBills)}</span>
              </div>
            )}
            {bank.savingsReserve > 0 && (
              <div class="receipt-line">
                <span class="muted">{t("savings_reserve")}</span>
                <span>{money(-bank.savingsReserve)}</span>
              </div>
            )}
            {bank.incomes
              .filter((i) => i.amount > 0 && new Date(i.date) < new Date(data.until.date))
              .map((i) => (
                <div class="receipt-line" key={i.date + i.label}>
                  <span class="muted">{t("expected_income", { label: i.label })}</span>
                  <span>{money(i.amount, { sign: true })}</span>
                </div>
              ))}
            <div class={`receipt-line total${data.period.shortfall > 0 ? " bad" : ""}`}>
              <span>{data.period.shortfall > 0 ? t("short_until_payday") : t("free_for_life")}</span>
              <span>{money(data.period.shortfall > 0 ? -data.period.shortfall : data.period.remaining)}</span>
            </div>
            {data.savings.buffer > 0 && (
              <div class="small muted" style={{ marginTop: 6 }}>
                {t("savings_buffer")}: {money(data.savings.buffer)}
              </div>
            )}
            {bank.unallocatedCash > 0 && (
              <div class="small muted" style={{ marginTop: 6 }}>
                {t("cash_unallocated", { amount: money(bank.unallocatedCash) })}
              </div>
            )}
          </>
        ) : (
          <>
            <div class="receipt-line">
              <span>{t("monthly_income")}</span>
              <b>{money(data.income.monthly + data.income.extra)}</b>
            </div>
            <div class="receipt-line">
              <span class="muted">{t("obligations")}</span>
              <span>{money(-data.income.obligations)}</span>
            </div>
            <div class="receipt-line">
              <span class="muted">{t("spent_period")}</span>
              <span>{money(-data.period.spent)}</span>
            </div>
            <div class={`receipt-line total${data.period.shortfall > 0 ? " bad" : ""}`}>
              <span>{data.period.shortfall > 0 ? t("short_until_payday") : t("available_until_payday")}</span>
              <span>{money(data.period.shortfall > 0 ? -data.period.shortfall : data.period.remaining)}</span>
            </div>
          </>
        )}
      </div>

      {bank && !bank.salaryRecognized && (
        <div class="card hint-card" style={{ marginTop: 12 }}>
          <span class="emoji">💼</span>
          <div>
            <b>{t("salary_hint_title")}</b>
            <span class="small muted">{t("salary_hint_text")}</span>
          </div>
        </div>
      )}

      {bank && bank.bills.length > 0 && (
        <>
          <div class="section-title">
            {t("upcoming_bills")}
            <button onClick={() => app.goTo("plans")}>{t("bills")}</button>
          </div>
          <div class="card flush">
            {bank.bills.slice(0, 4).map((bill) => (
              <div class="row" key={`${bill.id}-${bill.date}`}>
                <span class="icon-bubble">📌</span>
                <span class="grow">
                  <div class="title">{bill.label}</div>
                  <div class={`subtitle${bill.overdue ? " bad" : ""}`}>
                    {bill.overdue ? t("bill_overdue") : longDate(bill.date)}
                  </div>
                </span>
                <span class="side">
                  <span class="amount">{money(bill.amount)}</span>
                  {bill.overdue && bill.id && (
                    <button class="link-btn" onClick={() => markPaid(bill.id!)}>
                      {t("mark_paid")}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <div class="section-title">
        {t("recent_ops")}
        <button onClick={() => app.goTo("ops")}>{t("all_ops")}</button>
      </div>
      <div class="card flush">
        {data.recent.length === 0 ? (
          <div class="empty">{t("no_data")}</div>
        ) : (
          data.recent.map((tx) => <TxRow key={tx.id} tx={tx} showTime />)
        )}
      </div>
    </>
  );
}
