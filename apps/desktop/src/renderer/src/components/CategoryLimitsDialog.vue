<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import { currencySymbol, formatMoney } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useAnalyticsStore } from "../stores/analytics";
import { useBudgetStore } from "../stores/budget";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";

/** Limits on every category at once; an empty field means no limit. */
const open = defineModel<boolean>("open", { required: true });

const analytics = useAnalyticsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number) => formatMoney(cents, currency.value, settings.language, true);

/** What is typed per category, as text. */
const drafts = ref<Record<string, string>>({});
const busy = ref(false);
const error = ref<string | null>(null);

const asText = (cents: number | null) => (cents ? String(Math.round(cents / 100)) : "");
watch(open, async (isOpen) => {
  if (!isOpen) return;
  error.value = null;
  await analytics.refreshLimits().catch(() => {});
  drafts.value = Object.fromEntries(analytics.limits.map((l) => [l.category, asText(l.limit)]));
});

const invalid = (key: string) => {
  const text = drafts.value[key]?.trim() ?? "";
  return text !== "" && parseAmountCents(text) === null;
};
const changed = computed(() =>
  analytics.limits.filter((l) => {
    const text = drafts.value[l.category]?.trim() ?? "";
    return !invalid(l.category) && (text === "" ? null : parseAmountCents(text)) !== l.limit;
  })
);
const canSave = computed(() => changed.value.length > 0 && !analytics.limits.some((l) => invalid(l.category)));

async function save(): Promise<void> {
  if (!canSave.value || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    for (const l of changed.value) {
      const text = drafts.value[l.category]?.trim() ?? "";
      await analytics.setLimit(l.category, text === "" ? null : parseAmountCents(text));
    }
    open.value = false;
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
    :title="$t('limits.title')"
    :description="$t('limits.hint')"
    :close-label="$t('operations.close')"
    :width="520"
  >
    <form class="mt-5" @submit.prevent="save">
      <ul class="-mx-2 max-h-[52vh] overflow-y-auto">
        <li v-for="l in analytics.limits" :key="l.category" class="flex items-center gap-3 rounded-lg px-2 py-1.5">
          <div
            class="grid size-8 shrink-0 place-items-center rounded-lg"
            :class="TONE_CLASSES[categoryVisual(l.category).tone]"
          >
            <component :is="categoryVisual(l.category).icon" class="size-4" aria-hidden="true" />
          </div>
          <label :for="`limit-${l.category}`" class="min-w-0 flex-1">
            <div class="truncate text-[13px] font-medium">{{ l.title }}</div>
            <div class="tabular text-[11.5px] text-text-faint">
              {{ $t("limits.spent", { amount: money(l.spent) }) }}
            </div>
          </label>
          <div class="relative w-[132px] shrink-0">
            <input
              :id="`limit-${l.category}`"
              v-model="drafts[l.category]"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              :placeholder="$t('limits.none')"
              :aria-invalid="invalid(l.category)"
              class="tabular h-9 w-full rounded-lg border bg-bg-subtle pr-7 pl-3 text-right text-[13px] font-semibold transition-colors outline-none placeholder:font-normal placeholder:text-text-faint focus:border-accent"
              :class="invalid(l.category) ? 'border-danger' : 'border-line'"
            />
            <span
              class="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-[12px] text-text-faint"
            >
              {{ currencySymbol(currency, settings.language) }}
            </span>
          </div>
        </li>
      </ul>
      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>
      <div class="mt-6 flex justify-end gap-2">
        <button
          type="button"
          class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="open = false"
        >
          {{ $t("operations.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="!canSave || busy"
          class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
        >
          {{ $t("limits.save") }}
        </button>
      </div>
    </form>
  </AppDialog>
</template>
