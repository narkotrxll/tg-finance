import { createPinia } from "pinia";
import { createApp, watch } from "vue";
import App from "./App.vue";
import "./assets/main.css";
import { subscribe } from "./api";
import { applyLanguage, i18n } from "./i18n";
import { router } from "./router";
import { useAppStore } from "./stores/app";
import { useBudgetStore } from "./stores/budget";
import { useSettingsStore } from "./stores/settings";

async function bootstrap(): Promise<void> {
  const app = createApp(App);
  app.use(createPinia()).use(router).use(i18n);

  const settings = useSettingsStore();
  const budget = useBudgetStore();
  const appInfo = useAppStore();

  const [info] = await Promise.all([appInfo.load(), settings.load().catch(() => {})]);
  if (info) settings.setSystemLanguages(info.systemLanguages);
  watch(() => settings.language, applyLanguage, { immediate: true });

  // Category names in the summary come in the UI language, so a new language needs new data.
  watch(
    () => settings.language,
    () => void budget.refresh()
  );
  subscribe("budget:changed", () => void budget.refresh());
  subscribe("settings:changed", (updated) => (settings.settings = updated));

  app.mount("#app");
}

void bootstrap();
