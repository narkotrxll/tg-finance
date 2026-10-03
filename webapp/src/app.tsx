import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { api, ApiError, type Bootstrap, type Tx } from "./api";
import { AppContext, type AppContextValue, type OpsFilter, type Tab } from "./context";
import { setCurrency } from "./format";
import { setLanguage, t, type TextKey } from "./i18n";
import { closeApp, haptic, initData, launchParams } from "./telegram";
import { Home } from "./screens/Home";
import { Operations } from "./screens/Operations";
import { Analytics } from "./screens/Analytics";
import { Plans } from "./screens/Plans";
import { More } from "./screens/More";
import { TxSheet } from "./components/TxSheet";
import { AddCashSheet } from "./components/AddCashSheet";
import { LoadError } from "./components/States";
import { IconCalendar, IconChart, IconHome, IconList, IconMore } from "./components/icons";

const TABS: Array<[Tab, TextKey, () => preact.JSX.Element]> = [
  ["home", "tab_home", IconHome],
  ["ops", "tab_ops", IconList],
  ["stats", "tab_stats", IconChart],
  ["plans", "tab_plans", IconCalendar],
  ["more", "tab_more", IconMore],
];

export function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tab, setTab] = useState<Tab>("home");
  const [opsFilter, setOpsFilter] = useState<OpsFilter>({});
  const [version, setVersion] = useState(0);
  const [openTx, setOpenTx] = useState<Tx | number | null>(null);
  const [addCash, setAddCash] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number>();

  const load = () =>
    api
      .bootstrap()
      .then((b) => {
        setLanguage(b.lang);
        setCurrency(b.currency);
        setBoot(b);
        setError(null);
        // Opened from a card notification: show that operation
        const txId = Number(launchParams.get("tx"));
        if (txId > 0) setOpenTx(txId);
      })
      .catch(setError);

  useEffect(() => {
    // Opened outside Telegram: there is nobody to sign in
    if (!initData) {
      setError(new ApiError(401, { error: "unauthorized" }));
      return;
    }
    load();
    // Coming back to the app (e.g. after paying): refresh everything
    const onVisible = () => document.visibilityState === "visible" && setVersion((v) => v + 1);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const context = useMemo<AppContextValue | null>(
    () =>
      boot && {
        boot,
        version,
        changed: () => setVersion((v) => v + 1),
        toast: (message: string) => {
          setToast(message);
          window.clearTimeout(toastTimer.current);
          toastTimer.current = window.setTimeout(() => setToast(null), 2200);
        },
        openTx: (tx) => setOpenTx(tx),
        openAddCash: () => setAddCash(true),
        goTo: (next, filter) => {
          setOpsFilter(filter ?? {});
          setTab(next);
          window.scrollTo({ top: 0 });
        },
      },
    [boot, version]
  );

  if (error && !boot) {
    return (
      <div class="app">
        <LoadError error={error} onRetry={load} />
      </div>
    );
  }
  if (!boot || !context) {
    return (
      <div class="app">
        <div class="center-screen muted">{t("loading")}</div>
      </div>
    );
  }
  if (!boot.configured) {
    return (
      <div class="app">
        <div class="center-screen">
          <div class="big-emoji">🏦</div>
          <b>{t("not_configured_title")}</b>
          <div class="muted">{t("not_configured_text")}</div>
          <button class="btn" onClick={closeApp}>
            {t("close")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <AppContext.Provider value={context}>
      <main class="app">
        {tab === "home" && <Home />}
        {tab === "ops" && <Operations filter={opsFilter} onResetFilter={() => setOpsFilter({})} />}
        {tab === "stats" && <Analytics />}
        {tab === "plans" && <Plans />}
        {tab === "more" && <More />}
      </main>

      <nav class="tabbar">
        {TABS.map(([key, label, Icon]) => (
          <button
            key={key}
            class={tab === key ? "active" : ""}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => {
              if (tab !== key) haptic("select");
              context.goTo(key);
            }}
          >
            <Icon />
            {t(label)}
          </button>
        ))}
      </nav>

      {openTx !== null && <TxSheet tx={openTx} onClose={() => setOpenTx(null)} />}
      {addCash && <AddCashSheet onClose={() => setAddCash(false)} />}
      {toast && (
        <div class="toast" role="status">
          {toast}
        </div>
      )}
    </AppContext.Provider>
  );
}
