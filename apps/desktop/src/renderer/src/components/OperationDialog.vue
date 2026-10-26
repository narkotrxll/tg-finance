<script setup lang="ts">
import { Check, CreditCard, PenLine } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { SETTABLE_OPERATION_KINDS, type Operation } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import { formatDayHeading, formatMoney, formatTime } from "../lib/format";
import { useBudgetStore } from "../stores/budget";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import CategoryPicker from "./CategoryPicker.vue";
import UiSegmented from "./UiSegmented.vue";

type Kind = (typeof SETTABLE_OPERATION_KINDS)[number];

/** The operation being looked at; null closes the dialog. */
const selected = defineModel<Operation | null>({ required: true });

const { t } = useI18n();
const operations = useOperationsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();

const busy = ref(false);
const error = ref<string | null>(null);
const note = ref<string | null>(null);
const confirmDelete = ref(false);

const open = computed({
  get: () => selected.value !== null,
  set: (value: boolean) => {
    if (!value) selected.value = null;
  },
});
watch(
  () => selected.value?.id,
  () => {
    error.value = null;
    note.value = null;
    confirmDelete.value = false;
  }
);

const op = computed(() => selected.value);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const kinds = computed(() =>
  SETTABLE_OPERATION_KINDS.map((value) => ({ value, label: t(`operations.kinds.${value}`) }))
);
/** A refund is an expense going the other way; a cash withdrawal is shown as is. */
const kind = computed<Kind | null>(() => {
  const value = op.value?.kind;
  if (value === "refund") return "expense";
  return value === "expense" || value === "income" || value === "transfer" || value === "savings" ? value : null;
});
const showsCategory = computed(() => op.value?.kind === "expense" || op.value?.kind === "refund");

async function change(patch: { category?: string; kind?: Kind }): Promise<void> {
  const current = op.value;
  if (!current || busy.value) return;
  busy.value = true;
  error.value = null;
  note.value = null;
  try {
    const result = await operations.update({ id: current.id, ...patch });
    selected.value = result.operation;
    if (current.fromBank) {
      note.value =
        result.affected > 1
          ? t("operations.alsoChanged", { n: result.affected - 1 }, result.affected - 1)
          : t("operations.remembered");
    }
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

const category = computed({
  get: () => op.value?.category ?? "general",
  set: (value: string) => void change({ category: value }),
});
const kindModel = computed({
  get: () => kind.value ?? "expense",
  set: (value: Kind) => void change({ kind: value }),
});

async function remove(): Promise<void> {
  const current = op.value;
  if (!current) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  busy.value = true;
  try {
    await operations.remove(current.id);
    selected.value = null;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
    confirmDelete.value = false;
  }
}
</script>

<template>
  <AppDialog v-model:open="open" :title="op?.title ?? ''" :close-label="$t('operations.close')" :width="520">
    <template v-if="op">
      <div class="mt-4 flex items-center gap-4">
        <div
          class="grid size-12 shrink-0 place-items-center rounded-2xl"
          :class="TONE_CLASSES[categoryVisual(op.category).tone]"
        >
          <component :is="categoryVisual(op.category).icon" class="size-5.5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div
            class="selectable tabular text-[26px] leading-tight font-semibold tracking-[-0.02em]"
            :class="op.direction === 'in' ? 'text-success' : ''"
          >
            {{ op.direction === "in" ? "+" : "−" }}{{ formatMoney(op.amount, currency, settings.language) }}
          </div>
          <div class="mt-0.5 text-[12.5px] text-text-muted">
            {{ formatDayHeading(op.date, settings.language) }}, {{ formatTime(op.date, settings.language) }}
          </div>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap gap-2 text-[12px]">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-text-muted">
          <component :is="op.fromBank ? CreditCard : PenLine" class="size-3.5" aria-hidden="true" />
          {{ op.fromBank ? $t("operations.fromCard", { card: op.card ?? "Monobank" }) : $t("operations.typed") }}
        </span>
        <span v-if="op.isHold" class="rounded-full bg-warning-soft px-2.5 py-1 font-medium text-warning">
          {{ $t("operations.hold") }}
        </span>
      </div>

      <template v-if="op.fromBank && kind">
        <div class="mt-6 text-[13px] font-medium">{{ $t("operations.kind") }}</div>
        <UiSegmented v-model="kindModel" class="mt-2" :options="kinds" :label="$t('operations.kind')" />
      </template>

      <template v-if="showsCategory">
        <div class="mt-5 text-[13px] font-medium">{{ $t("operations.category") }}</div>
        <CategoryPicker
          v-model="category"
          class="mt-2"
          :categories="operations.categories"
          :label="$t('operations.category')"
        />
      </template>

      <p v-if="note" class="mt-4 flex items-center gap-1.5 text-[12.5px] text-success" role="status">
        <Check class="size-3.5" aria-hidden="true" />
        {{ note }}
      </p>
      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

      <div class="mt-6 flex items-center justify-between">
        <button
          v-if="!op.fromBank"
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-45"
          :class="
            confirmDelete ? 'bg-danger-soft text-danger' : 'text-text-muted hover:bg-danger-soft hover:text-danger'
          "
          @click="remove"
        >
          {{ confirmDelete ? $t("operations.deleteSure") : $t("operations.delete") }}
        </button>
        <span v-else />
        <button
          type="button"
          class="inline-flex h-9 items-center rounded-lg border border-line px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="selected = null"
        >
          {{ $t("operations.close") }}
        </button>
      </div>
    </template>
  </AppDialog>
</template>
