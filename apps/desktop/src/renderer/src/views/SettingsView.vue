<script setup lang="ts">
import { Bot, Bug, Code, Database } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { Language, Settings } from "@shared/domain";
import { call, errorCode } from "../api";
import LogoMark from "../components/LogoMark.vue";
import PageHeader from "../components/PageHeader.vue";
import UiSegmented from "../components/UiSegmented.vue";
import { errorText } from "../i18n";
import { useAppStore } from "../stores/app";
import { useSettingsStore } from "../stores/settings";

const { t } = useI18n();
const settings = useSettingsStore();
const app = useAppStore();

const themes = computed(() =>
  (["system", "dark", "light"] as const).map((value) => ({ value, label: t(`settings.themes.${value}`) }))
);
// Language names stay in their own language, so anyone can find theirs.
const languages = computed(() => [
  { value: "system", label: t("settings.languageSystem") },
  { value: "uk", label: "Українська" },
  { value: "ru", label: "Русский" },
  { value: "en", label: "English" },
]);

const theme = computed({
  get: () => settings.settings.theme,
  set: (value: Settings["theme"]) => void settings.update({ theme: value }),
});
const language = computed({
  get: () => settings.settings.language ?? "system",
  set: (value: string) => void settings.update({ language: value === "system" ? null : (value as Language) }),
});

// Where the budget lives: the app's own file, or the bot's finance.db shared with it.
const botDatabase = computed(() => settings.settings.databasePath);
const dataBusy = ref(false);
const dataError = ref<string | null>(null);

async function changeDatabase(action: () => Promise<unknown>): Promise<void> {
  dataBusy.value = true;
  dataError.value = null;
  try {
    await action();
  } catch (failure) {
    dataError.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    dataBusy.value = false;
  }
}
</script>

<template>
  <div>
    <PageHeader :title="$t('settings.title')" />

    <section class="rise-in rounded-2xl border border-line bg-surface">
      <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
        {{ $t("settings.appearance") }}
      </h2>
      <div class="flex items-center justify-between gap-6 border-t border-line px-5 py-3.5">
        <span class="text-[13.5px] font-medium">{{ $t("settings.theme") }}</span>
        <UiSegmented v-model="theme" :options="themes" :label="$t('settings.theme')" />
      </div>
      <div class="flex items-center justify-between gap-6 border-t border-line px-5 py-3.5">
        <span class="text-[13.5px] font-medium">{{ $t("settings.language") }}</span>
        <UiSegmented v-model="language" :options="languages" :label="$t('settings.language')" />
      </div>
    </section>

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 1">
      <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
        {{ $t("settings.data") }}
      </h2>
      <div class="flex items-center gap-4 border-t border-line px-5 py-3.5">
        <div class="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
          <component :is="botDatabase ? Bot : Database" class="size-4.5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-[13.5px] font-medium">
            {{ botDatabase ? $t("settings.dataBot") : $t("settings.dataOwn") }}
          </div>
          <div class="text-[12px] text-text-faint">
            <span v-if="botDatabase" class="selectable block truncate" :title="botDatabase">{{ botDatabase }}</span>
            <span v-else>{{ $t("settings.dataSource") }}</span>
          </div>
        </div>
        <button
          v-if="!app.info?.demo"
          type="button"
          :disabled="dataBusy"
          class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
          @click="changeDatabase(() => call(botDatabase ? 'setup:disconnectBotDatabase' : 'setup:connectBotDatabase'))"
        >
          {{ botDatabase ? $t("settings.disconnectBot") : $t("settings.connectBot") }}
        </button>
      </div>
      <p v-if="dataError" class="border-t border-line px-5 py-3 text-[12.5px] text-danger" role="alert">
        {{ dataError }}
      </p>
    </section>

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 2">
      <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
        {{ $t("settings.about") }}
      </h2>
      <div class="flex items-center gap-4 border-t border-line px-5 py-4">
        <LogoMark :size="40" />
        <div class="min-w-0 flex-1">
          <div class="text-[15px] font-semibold">{{ $t("app.name") }}</div>
          <div v-if="app.info" class="text-[12.5px] text-text-muted">
            {{ $t("settings.version", { version: app.info.version }) }} · Electron {{ app.info.electron }}
          </div>
        </div>
        <button
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="call('app:openExternal', 'repository')"
        >
          <Code class="size-3.5" aria-hidden="true" />
          {{ $t("settings.sourceCode") }}
        </button>
        <button
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="call('app:openExternal', 'issues')"
        >
          <Bug class="size-3.5" aria-hidden="true" />
          {{ $t("settings.reportProblem") }}
        </button>
      </div>
    </section>
  </div>
</template>
