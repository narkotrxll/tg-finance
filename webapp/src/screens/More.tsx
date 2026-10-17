// Family, linked cards and jars, and a few read-only settings.
import { useEffect, useState } from "preact/hooks";
import { api, type Settings } from "../api";
import { memberName, memberOf, useApp } from "../context";
import { money } from "../format";
import { t, type TextKey } from "../i18n";
import { haptic, shareLink } from "../telegram";
import { Avatar } from "../components/Avatar";
import { LoadError, Skeleton } from "../components/States";

const CURRENCIES: Record<number, string> = { 980: "UAH", 840: "USD", 978: "EUR" };

export function More() {
  const app = useApp();
  const [data, setData] = useState<Settings | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = () =>
    api
      .settings()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(setError);

  useEffect(() => {
    load();
  }, [app.version]);

  if (error && !data) return <LoadError error={error} onRetry={load} />;
  if (!data) return <Skeleton blocks={[200, 260]} />;

  const setAlerts = async (mode: "all" | "large" | "off") => {
    haptic("select");
    setData({ ...data, family: { ...data.family, myAlerts: mode } });
    await api.setAlerts(mode);
  };

  const toggle = async (id: number, tracked: boolean) => {
    haptic("select");
    setData({ ...data, accounts: data.accounts.map((a) => (a.id === id ? { ...a, tracked } : a)) });
    await api.setTracked(id, tracked);
    app.changed();
  };

  const invite = async () => {
    const { link } = await api.invite();
    haptic("success");
    shareLink(link, t("invite_share_text"));
  };

  const cards = data.accounts.filter((a) => !a.isJar);
  const jars = data.accounts.filter((a) => a.isJar);
  const family = data.family.members;
  const modeKey = `mode_${data.savingsMode}` as TextKey;

  const balanceText = (a: Settings["accounts"][number]) => {
    if (a.balance === null) return "";
    const own = a.balance - a.creditLimit;
    const currency = CURRENCIES[a.currencyCode] || "UAH";
    const formatted = money(Math.abs(own)).replace("₴", currency === "UAH" ? "₴" : currency);
    return a.creditLimit > 0 && own < 0 ? t("credit_used", { amount: formatted }) : formatted;
  };

  return (
    <>
      <div class="screen-title">{t("tab_more")}</div>

      <div class="section-title">{t("family")}</div>
      <div class="card flush">
        {family.map((m) => (
          <div class="row" key={m.id}>
            <Avatar member={m} large />
            <span class="grow">
              <div class="title">
                {memberName(m)}
                {m.isMe && <span class="muted"> · {t("you")}</span>}
              </div>
              {m.role === "owner" && <div class="subtitle">{t("owner")}</div>}
            </span>
          </div>
        ))}
        {family.length === 1 && (
          <div class="row">
            <span class="small muted">{t("solo_hint")}</span>
          </div>
        )}
      </div>
      {family.length > 1 && (
        <div class="card" style={{ marginTop: 12 }}>
          <div class="stat-label" style={{ marginBottom: 8 }}>
            {t("partner_alerts")}
          </div>
          <div class="segmented">
            {(["all", "large", "off"] as const).map((mode) => (
              <button key={mode} class={data.family.myAlerts === mode ? "active" : ""} onClick={() => setAlerts(mode)}>
                {t(`alerts_${mode}` as TextKey)}
              </button>
            ))}
          </div>
        </div>
      )}
      {data.family.isOwner && (
        <button class="btn secondary block" style={{ marginTop: 12 }} onClick={invite}>
          💌 {t("invite_partner")}
        </button>
      )}

      <div class="section-title">{t("cards")}</div>
      {cards.length === 0 ? (
        <div class="card small muted">{t("no_cards")}</div>
      ) : (
        <div class="card flush">
          {cards.map((a) => {
            const owner = memberOf(app.boot, a.memberId);
            return (
              <button class="row" key={a.id} onClick={() => toggle(a.id, !a.tracked)}>
                <span class="icon-bubble">💳</span>
                <span class="grow">
                  <div class="title">{a.name}</div>
                  <div class={`subtitle${a.linked ? "" : " bad"}`}>
                    {[family.length > 1 ? memberName(owner) : null, a.linked ? balanceText(a) : t("token_broken")]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </span>
                <span
                  class={`switch${a.tracked ? " on" : ""}`}
                  role="switch"
                  aria-checked={a.tracked}
                  aria-label={a.name}
                />
              </button>
            );
          })}
        </div>
      )}
      {cards.length > 0 && (
        <div class="small muted" style={{ margin: "8px 16px 0" }}>
          {t("tracked_hint")}
        </div>
      )}

      {jars.length > 0 && (
        <>
          <div class="section-title">{t("jars")}</div>
          <div class="card flush">
            {jars.map((j) => (
              <div class="row" key={j.id}>
                <span class="icon-bubble">🫙</span>
                <span class="grow title">{j.name}</span>
                <span class="amount">{balanceText(j)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div class="section-title">{t("savings_mode")}</div>
      <div class="card">
        <b>{t(modeKey)}</b>
        {data.savingsMode === "custom" && data.customDailyLimit ? ` · ${money(data.customDailyLimit)}` : ""}
        <div class="small muted" style={{ marginTop: 4 }}>
          {t("change_in_bot")}
        </div>
      </div>

      <p class="small muted" style={{ textAlign: "center", margin: "24px 16px" }}>
        🔒 {t("about")}
      </p>
    </>
  );
}
