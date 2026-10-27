import { createPinia } from "pinia";
import { createApp, watch } from "vue";
import App from "./App.vue";
import "./assets/main.css";
import { subscribe } from "./api";
import { applyLanguage, i18n } from "./i18n";
import { router } from "./router";
import { useAnalyticsStore } from "./stores/analytics";
import { useAppStore } from "./stores/app";
import { useBankStore } from "./stores/bank";
import { useBudgetStore } from "./stores/budget";
import { useFamilyStore } from "./stores/family";
import { useOperationsStore } from "./stores/operations";
import { usePlansStore } from "./stores/plans";
import { useSettingsStore } from "./stores/settings";

async function bootstrap(): Promise<void> {
  const app = createApp(App);
  app.use(createPinia()).use(router).use(i18n);

  const settings = useSettingsStore();
  const budget = useBudgetStore();
  const appInfo = useAppStore();
  const bank = useBankStore();
  const operations = useOperationsStore();
  const analytics = useAnalyticsStore();
  const plans = usePlansStore();
  const family = useFamilyStore();

  const [info] = await Promise.all([appInfo.load(), settings.load().catch(() => {})]);
  if (info) settings.setSystemLanguages(info.systemLanguages);
  watch(() => settings.language, applyLanguage, { immediate: true });

  // Category names in the summary come in the UI language, so a new language needs new data.
  watch(
    () => settings.language,
    () => {
      void budget.refresh();
      if (operations.loaded) void operations.refresh().catch(() => {});
      if (analytics.loaded) void analytics.refresh().catch(() => {});
      if (analytics.category) void analytics.refreshCategory().catch(() => {});
      if (analytics.limitsLoaded) void analytics.refreshLimits().catch(() => {});
    }
  );
  // Cards and balances change together with the budget (a sync, a new token, another database).
  subscribe("budget:changed", () => {
    void budget.refresh();
    void bank.refresh().catch(() => {});
    if (operations.loaded) void operations.refresh().catch(() => {});
    if (analytics.loaded) void analytics.refresh().catch(() => {});
    if (analytics.category) void analytics.refreshCategory().catch(() => {});
    if (analytics.limitsLoaded) void analytics.refreshLimits().catch(() => {});
    if (plans.loaded) void plans.refresh().catch(() => {});
    // Who paid is picked in the add dialog and the operations filter, so the family is always at hand.
    void family.refresh().catch(() => {});
  });
  void bank.refresh().catch(() => {});
  void family.refresh().catch(() => {});
  subscribe("settings:changed", (updated) => (settings.settings = updated));
  subscribe("update:changed", (state) => (appInfo.update = state));
  // From the tray menu or a clicked notification.
  subscribe("ui:command", (command) => {
    if (command === "operations") void router.push("/operations");
    else if (command === "today") void router.push("/");
    else if (budget.summary) operations.addOpen = true;
  });

  app.mount("#app");
}

void bootstrap();
