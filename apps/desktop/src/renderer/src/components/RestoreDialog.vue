<script setup lang="ts">
import { ArchiveRestore, CreditCard, FileClock, ListChecks, TriangleAlert } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import type { BackupFile } from "@shared/domain";
import { call, errorCode } from "../api";
import { errorText } from "../i18n";
import { formatDayMonth, formatOperationTime } from "../lib/format";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";

/** The picked file, described before it replaces the data; null when closed. */
const target = defineModel<BackupFile | null>({ required: true });
const emit = defineEmits<{ restored: [name: string] }>();

const settings = useSettingsStore();
const busy = ref(false);
const error = ref<string | null>(null);

const open = computed({
  get: () => target.value !== null,
  set: (value: boolean) => {
    if (!value && !busy.value) target.value = null;
  },
});
watch(target, () => (error.value = null));

async function restore(): Promise<void> {
  const file = target.value;
  if (!file || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await call("backup:restore");
    target.value = null;
    emit("restored", file.name);
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="$t('settings.restoreTitle')"
    :description="target?.name"
    :close-label="$t('operations.close')"
    :width="480"
  >
    <template v-if="target">
      <ul class="mt-5 space-y-2.5 text-[13px]">
        <li class="flex items-center gap-3">
          <FileClock class="size-4 shrink-0 text-text-faint" aria-hidden="true" />
          {{ $t("settings.restoreChanged", { date: formatOperationTime(target.changedAt, settings.language) }) }}
        </li>
        <li class="flex items-center gap-3">
          <ListChecks class="size-4 shrink-0 text-text-faint" aria-hidden="true" />
          <span>
            {{ $t("settings.restoreOperations", { n: target.operations }, target.operations) }}
            <template v-if="target.lastOperation">
              · {{ $t("settings.restoreLast", { date: formatDayMonth(target.lastOperation, settings.language) }) }}
            </template>
          </span>
        </li>
        <li v-if="target.cards > 0" class="flex items-center gap-3">
          <CreditCard class="size-4 shrink-0 text-text-faint" aria-hidden="true" />
          {{ $t("settings.restoreCards", { n: target.cards }) }}
        </li>
      </ul>

      <p v-if="target.budgets === 0" class="mt-4 text-[12.5px] text-text-muted">{{ $t("settings.restoreEmpty") }}</p>
      <p v-if="target.cardsToReconnect > 0" class="mt-4 text-[12.5px] text-text-muted">
        {{ $t("settings.restoreReconnect", { n: target.cardsToReconnect }, target.cardsToReconnect) }}
      </p>

      <div class="mt-5 flex gap-3 rounded-xl bg-warning-soft px-4 py-3 text-[12.5px] text-text">
        <TriangleAlert class="mt-px size-4 shrink-0 text-warning" aria-hidden="true" />
        <p>{{ $t("settings.restoreWarning") }}</p>
      </div>

      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>
      <div class="mt-6 flex justify-end gap-2">
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="target = null"
        >
          {{ $t("operations.cancel") }}
        </button>
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
          @click="restore"
        >
          <ArchiveRestore class="size-4" aria-hidden="true" />
          {{ $t("settings.restoreConfirm") }}
        </button>
      </div>
    </template>
  </AppDialog>
</template>
