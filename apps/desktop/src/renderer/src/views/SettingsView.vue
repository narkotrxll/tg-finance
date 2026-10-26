<script setup lang="ts">
import {
  ArchiveRestore,
  Bot,
  Bug,
  Code,
  CreditCard,
  Database,
  DatabaseBackup,
  FolderOpen,
  PiggyBank,
  Plus,
  RefreshCw,
} from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { BackupFile, BackupState, Language, Settings } from "@shared/domain";
import { call, errorCode } from "../api";
import LogoMark from "../components/LogoMark.vue";
import PageHeader from "../components/PageHeader.vue";
import RestoreDialog from "../components/RestoreDialog.vue";
import UiSegmented from "../components/UiSegmented.vue";
import { errorText } from "../i18n";
import { formatAgo, formatMoney, formatOperationTime } from "../lib/format";
import { useAppStore } from "../stores/app";
import { useBankStore } from "../stores/bank";
import { useSettingsStore } from "../stores/settings";

const { t } = useI18n();
const settings = useSettingsStore();
const app = useAppStore();
const bank = useBankStore();
void bank.refresh().catch(() => {});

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

// Copies: the daily ones, one saved by hand, and restoring the app's own database from a file.
const backup = ref<BackupState | null>(null);
const backupNote = ref<{ text: string; error: boolean; reveal: boolean } | null>(null);
const picked = ref<BackupFile | null>(null);
const refreshBackup = async () => (backup.value = await call("backup:state"));
void refreshBackup().catch(() => {});
watch(botDatabase, () => void refreshBackup().catch(() => {}));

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

// Cards: "update now" and removing, with a second click to confirm the removal.
const bankBusy = ref(false);
const bankNote = ref<{ text: string; error: boolean } | null>(null);
const confirmRemove = ref<number | null>(null);

async function bankAction(action: () => Promise<string | null>): Promise<void> {
  bankBusy.value = true;
  bankNote.value = null;
  try {
    const text = await action();
    if (text) bankNote.value = { text, error: false };
  } catch (failure) {
    const message = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
    bankNote.value = { text: message, error: true };
  } finally {
    bankBusy.value = false;
  }
}

function syncNow(): void {
  void bankAction(async () => {
    const result = await bank.syncNow();
    return result.waitSeconds === null
      ? t("bank.synced", { n: result.imported })
      : t("bank.syncWait", { seconds: result.waitSeconds });
  });
}

function remove(id: number): void {
  if (confirmRemove.value !== id) {
    confirmRemove.value = id;
    return;
  }
  confirmRemove.value = null;
  void bankAction(async () => {
    await bank.remove(id);
    return null;
  });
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

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 1">
      <div class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h2 class="text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">{{ $t("bank.title") }}</h2>
        <div v-if="!bank.state.managedByBot && !app.info?.demo" class="flex gap-2">
          <button
            v-if="bank.state.accounts.length > 0"
            type="button"
            :disabled="bankBusy"
            class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
            @click="syncNow"
          >
            <RefreshCw class="size-3.5" :class="bankBusy ? 'animate-spin' : ''" aria-hidden="true" />
            {{ $t("bank.syncNow") }}
          </button>
          <button
            type="button"
            class="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[12.5px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
            :title="bank.state.accounts.length > 0 ? $t('bank.connectMore') : undefined"
            @click="bank.connectOpen = true"
          >
            <Plus class="size-3.5" aria-hidden="true" />
            {{ $t("bank.connect") }}
          </button>
        </div>
      </div>
      <p v-if="bank.state.managedByBot" class="border-t border-line px-5 py-3 text-[12.5px] text-text-muted">
        {{ $t("bank.managedByBot") }}
      </p>
      <p
        v-if="bank.state.accounts.length === 0 && !bank.state.managedByBot"
        class="border-t border-line px-5 py-4 text-[13px] text-text-muted"
      >
        {{ $t("bank.empty") }}
      </p>
      <ul v-else>
        <li
          v-for="account in bank.state.accounts"
          :key="account.id"
          class="flex items-center gap-3 border-t border-line px-5 py-3"
        >
          <div class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-text-muted">
            <component :is="account.isJar ? PiggyBank : CreditCard" class="size-4.5" aria-hidden="true" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <span class="truncate text-[13.5px] font-medium">{{ account.name }}</span>
              <span
                v-if="!account.isTracked"
                class="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-faint"
              >
                {{ $t("bank.notTracked") }}
              </span>
            </div>
            <div class="text-[12px] text-text-faint">
              <template v-if="account.balance !== null">{{
                formatMoney(account.balance, account.currency, settings.language)
              }}</template>
              <template v-if="account.updatedAt">
                · {{ $t("bank.updated", { time: formatAgo(account.updatedAt, settings.language) }) }}
              </template>
            </div>
          </div>
          <button
            v-if="!bank.state.managedByBot"
            type="button"
            :disabled="bankBusy"
            class="inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-[12.5px] font-medium transition-colors disabled:opacity-45"
            :class="
              confirmRemove === account.id
                ? 'bg-danger-soft text-danger'
                : 'text-text-faint hover:bg-surface-2 hover:text-text'
            "
            :title="confirmRemove === account.id ? $t('bank.removeConfirm', { name: account.name }) : undefined"
            @click="remove(account.id)"
            @blur="confirmRemove = confirmRemove === account.id ? null : confirmRemove"
          >
            {{ confirmRemove === account.id ? $t("bank.removeSure") : $t("bank.remove") }}
          </button>
        </li>
      </ul>
      <p
        v-if="bankNote"
        class="border-t border-line px-5 py-3 text-[12.5px]"
        :class="bankNote.error ? 'text-danger' : 'text-text-muted'"
        role="status"
      >
        {{ bankNote.text }}
      </p>
    </section>

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 2">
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

    <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 3">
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
