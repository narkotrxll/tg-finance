<script setup lang="ts">
import { ArchiveRestore, Bot, Bug, Code, Database, DatabaseBackup, FolderOpen, RefreshCw } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { BackupFile, BackupState, BudgetSettings, Language, Settings } from "@shared/domain";
import { call, errorCode } from "../api";
import LogoMark from "../components/LogoMark.vue";
import PageHeader from "../components/PageHeader.vue";
import BudgetDialog from "../components/BudgetDialog.vue";
import RestoreDialog from "../components/RestoreDialog.vue";
import SettingToggle from "../components/SettingToggle.vue";
import UiSegmented from "../components/UiSegmented.vue";
import { errorText } from "../i18n";
import { formatDayMonth, formatMoney, formatOperationTime } from "../lib/format";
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

// The budget itself: income, payday, savings mode, time zone (the bot's settings too).
const budget = ref<BudgetSettings | null>(null);
const budgetOpen = ref(false);
const refreshBudget = async () => (budget.value = await call("budget:settings").catch(() => null));
void refreshBudget();
const money = (cents: number) => formatMoney(cents, budget.value?.currency ?? "UAH", settings.language, true);
const paydayText = computed(() => {
  const payday = budget.value?.payday;
  if (!payday) return "";
  switch (payday.type) {
    case "monthly":
      return t("budget.monthlyLine", { day: payday.day });
    case "twice_monthly":
      return t("budget.twiceLine", {
        first: payday.first,
        second: payday.second === 0 ? t("budget.lastDay") : t("budget.twiceLineDay", { day: payday.second }),
      });
    case "biweekly":
      return t("budget.biweeklyLine");
    default:
      return t("budget.schedules.last_day");
  }
});
const modeText = computed(() => {
  const current = budget.value;
  if (!current) return "";
  return current.savingsMode === "custom" && current.customDailyLimitCents
    ? t("budget.customLine", { amount: money(current.customDailyLimitCents) })
    : t(`budget.modes.${current.savingsMode}`);
});

/** An on/off setting, saved as soon as it is switched. */
const toggle = (key: "notifySpending" | "notifyIncome" | "launchAtLogin" | "keepInTray" | "impulseCheck") =>
  computed({
    get: () => settings.settings[key],
    set: (value: boolean) => void settings.update({ [key]: value }),
  });
const notifySpending = toggle("notifySpending");
const notifyIncome = toggle("notifyIncome");
const launchAtLogin = toggle("launchAtLogin");
const keepInTray = toggle("keepInTray");
const impulseCheck = toggle("impulseCheck");
// The system starts the app at login on Windows and macOS.
const canLaunchAtLogin = computed(() => app.info?.platform === "win32" || app.info?.platform === "darwin");

// The app's own updates: what the updater is doing, in a word.
const update = computed(() => app.update);
const updateText = computed(() => {
  const state = update.value;
  if (!state) return null;
  switch (state.status) {
    case "checking":
      return t("settings.updateChecking");
    case "upToDate":
      return t("settings.updateUpToDate");
    case "downloading":
      return t("settings.updateDownloading", { version: state.version, percent: state.percent ?? 0 });
    case "ready":
      return t("settings.updateReady", { version: state.version });
    case "failed":
      return t("settings.updateFailed");
    default:
      return null;
  }
});

// Where the budget lives: the app's own file, or the bot's finance.db shared with it.
const botDatabase = computed(() => settings.settings.databasePath);
const dataBusy = ref(false);
const dataError = ref<string | null>(null);

// Copies: the daily ones, one saved by hand, and restoring the app's own database from a file.
const backup = ref<BackupState | null>(null);
const backupNote = ref<{ text: string; error: boolean; reveal: boolean } | null>(null);
const picked = ref<BackupFile | null>(null);
const refreshBackup = async () => (backup.value = await call("backup:state"));
void refreshBackup().catch(() => {});
watch(botDatabase, () => {
  void refreshBackup().catch(() => {});
  void refreshBudget();
});

function backupAction(action: () => Promise<void>): void {
  void changeDatabase(async () => {
    backupNote.value = null;
    try {
      await action();
    } catch (failure) {
      const text = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
      backupNote.value = { text, error: true, reveal: false };
    }
  });
}

function saveCopy(): void {
  backupAction(async () => {
    const result = await call("backup:save");
    if (result.saved)
      backupNote.value = { text: t("settings.saved", { name: result.name }), error: false, reveal: true };
  });
}

function pickCopy(): void {
  backupAction(async () => {
    picked.value = await call("backup:pick");
  });
}

function restored(name: string): void {
  backupNote.value = { text: t("settings.restored", { name }), error: false, reveal: false };
  void refreshBackup().catch(() => {});
}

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

    <section v-if="budget" class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 1">
      <div class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h2 class="text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">{{ $t("budget.title") }}</h2>
        <button
          type="button"
          class="inline-flex h-8 items-center rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="budgetOpen = true"
        >
          {{ $t("budget.edit") }}
        </button>
      </div>
      <dl class="text-[13.5px]">
        <div class="flex items-center justify-between gap-6 border-t border-line px-5 py-3">
          <dt class="font-medium">{{ $t("budget.income") }}</dt>
          <dd class="tabular text-right text-text-muted">
            {{ money(budget.monthlyIncomeCents) }}
            <template v-if="budget.monthlySavingsCents > 0">
              · {{ $t("budget.savingsLine", { amount: money(budget.monthlySavingsCents) }) }}
            </template>
          </dd>
        </div>
        <div class="flex items-center justify-between gap-6 border-t border-line px-5 py-3">
          <dt class="font-medium">{{ $t("budget.payday") }}</dt>
          <dd class="text-right text-text-muted first-letter:uppercase">
            {{ paydayText }} ·
            {{ $t("budget.paydayNext", { date: formatDayMonth(budget.nextPayday, settings.language) }) }}
          </dd>
        </div>
        <div class="flex items-center justify-between gap-6 border-t border-line px-5 py-3">
          <dt class="font-medium">{{ $t("budget.mode") }}</dt>
          <dd class="text-right text-text-muted">{{ modeText }}</dd>
        </div>
        <div class="flex items-center justify-between gap-6 border-t border-line px-5 py-3">
          <dt class="font-medium">{{ $t("budget.timezone") }}</dt>
          <dd class="text-right text-text-muted">{{ budget.timezone }}</dd>
        </div>
        <div v-if="budget.mode === 'balance'" class="border-t border-line px-5 py-3">
          <dt class="font-medium">{{ $t("budget.salaries") }}</dt>
          <dd v-if="budget.salaries.length === 0" class="mt-1 text-[12.5px] text-text-faint">
            {{ $t("budget.noSalaries") }}
          </dd>
          <dd
            v-for="salary in budget.salaries"
            :key="salary.label + salary.typicalDay"
            class="mt-1.5 flex justify-between gap-4 text-[12.5px]"
          >
            <span class="truncate">{{ salary.label }}</span>
            <span class="tabular shrink-0 text-text-muted">
              {{ $t("budget.salaryLine", { day: salary.typicalDay, amount: money(salary.expected) }) }} ·
              {{ $t("budget.salaryNext", { date: formatDayMonth(salary.next, settings.language) }) }}
            </span>
          </dd>
        </div>
      </dl>
      <SettingToggle
        v-model="impulseCheck"
        :label="$t('settings.impulseCheck')"
        :hint="$t('settings.impulseCheckHint')"
      />
    </section>
    <BudgetDialog v-model:open="budgetOpen" :current="budget" @saved="refreshBudget" />

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 2">
      <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
        {{ $t("settings.notifications") }}
      </h2>
      <SettingToggle
        v-model="notifySpending"
        :label="$t('settings.notifySpending')"
        :hint="$t('settings.notifySpendingHint')"
      />
      <SettingToggle
        v-model="notifyIncome"
        :label="$t('settings.notifyIncome')"
        :hint="$t('settings.notifyIncomeHint')"
      />
    </section>

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 3">
      <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
        {{ $t("settings.background") }}
      </h2>
      <SettingToggle
        v-if="canLaunchAtLogin"
        v-model="launchAtLogin"
        :label="app.info?.platform === 'darwin' ? $t('settings.launchAtLoginMac') : $t('settings.launchAtLogin')"
        :hint="$t('settings.launchAtLoginHint')"
      />
      <SettingToggle v-model="keepInTray" :label="$t('settings.keepInTray')" :hint="$t('settings.keepInTrayHint')" />
    </section>

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 4">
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

      <div class="flex items-center gap-4 border-t border-line px-5 py-3.5">
        <div class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-text-muted">
          <DatabaseBackup class="size-4.5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-[13.5px] font-medium">{{ $t("settings.backups") }}</div>
          <div v-if="backup?.automatic" class="text-[12px] text-text-faint">
            {{ $t("settings.backupsDaily", { n: backup.kept }) }}
            {{
              backup.latest
                ? $t("settings.backupsLatest", { time: formatOperationTime(backup.latest.savedAt, settings.language) })
                : $t("settings.backupsNone")
            }}
          </div>
        </div>
        <button
          v-if="backup?.automatic"
          type="button"
          class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="backupAction(() => call('backup:reveal', 'daily').then(() => {}))"
        >
          <FolderOpen class="size-3.5" aria-hidden="true" />
          {{ $t("settings.openFolder") }}
        </button>
        <button
          type="button"
          :disabled="dataBusy"
          class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
          @click="saveCopy"
        >
          {{ $t("settings.saveCopy") }}
        </button>
      </div>

      <div class="flex items-center gap-4 border-t border-line px-5 py-3.5">
        <div class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-text-muted">
          <ArchiveRestore class="size-4.5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-[13.5px] font-medium">{{ $t("settings.restore") }}</div>
          <div class="text-[12px] text-text-faint">
            {{
              backup?.canRestore !== false
                ? $t("settings.restoreHint")
                : app.info?.demo
                  ? $t("errors.demoMode")
                  : $t("settings.restoreBot")
            }}
          </div>
        </div>
        <button
          type="button"
          :disabled="dataBusy || backup?.canRestore === false"
          class="inline-flex h-8 shrink-0 items-center rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-45"
          @click="pickCopy"
        >
          {{ $t("settings.chooseFile") }}
        </button>
      </div>
      <p
        v-if="backupNote"
        class="flex items-center gap-3 border-t border-line px-5 py-3 text-[12.5px]"
        :class="backupNote.error ? 'text-danger' : 'text-text-muted'"
        role="status"
      >
        <span class="min-w-0 flex-1">{{ backupNote.text }}</span>
        <button
          v-if="backupNote.reveal"
          type="button"
          class="shrink-0 font-medium text-accent-text hover:underline"
          @click="call('backup:reveal', 'saved')"
        >
          {{ $t("settings.showSaved") }}
        </button>
      </p>
    </section>
    <RestoreDialog v-model="picked" @restored="restored" />

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 5">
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
          <div
            v-if="updateText"
            class="mt-0.5 text-[12px]"
            :class="update?.status === 'ready' ? 'font-medium text-accent-text' : 'text-text-faint'"
            role="status"
          >
            {{ updateText }}
          </div>
        </div>
        <button
          v-if="update?.status === 'ready'"
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[12.5px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
          @click="call('update:install')"
        >
          {{ $t("settings.updateInstall") }}
        </button>
        <button
          v-else-if="update && update.status !== 'unavailable'"
          type="button"
          :disabled="update.status === 'checking' || update.status === 'downloading'"
          class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
          @click="app.checkForUpdate().catch(() => {})"
        >
          <RefreshCw class="size-3.5" :class="update.status === 'checking' ? 'animate-spin' : ''" aria-hidden="true" />
          {{ $t("settings.updateCheck") }}
        </button>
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
