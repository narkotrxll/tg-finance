<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import type { Operation } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { currencySymbol, formatOperationTime } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useBudgetStore } from "../stores/budget";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import CategoryPicker from "./CategoryPicker.vue";

const operations = useOperationsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();

const amount = ref("");
const title = ref("");
const category = ref("general");
const busy = ref(false);
const error = ref<string | null>(null);
/** A card payment with the same amount: shown once, then "add anyway" records it. */
const duplicate = ref<Operation | null>(null);
const amountInput = ref<HTMLInputElement | null>(null);

const amountCents = computed(() => parseAmountCents(amount.value));
const canSave = computed(() => amountCents.value !== null && title.value.trim() !== "" && !busy.value);
const currency = computed(() => budget.summary?.currency ?? "UAH");

watch(
  () => operations.addOpen,
  async (open) => {
    if (!open) return;
    amount.value = "";
    title.value = "";
    category.value = "general";
    error.value = null;
    duplicate.value = null;
    if (operations.categories.length === 0) await operations.refresh().catch(() => {});
    await nextTick();
    amountInput.value?.focus();
  }
);
// Changing the amount or name makes it a new question.
watch([amount, title], () => (duplicate.value = null));

async function save(force = false): Promise<void> {
  const cents = amountCents.value;
  if (cents === null || !canSave.value) return;
  busy.value = true;
  error.value = null;
  try {
    const result = await operations.add({ amountCents: cents, title: title.value, category: category.value, force });
    if (result.status === "duplicate") {
      duplicate.value = result.duplicate;
      return;
    }
    operations.addOpen = false;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppDialog
    v-model:open="operations.addOpen"
    :title="$t('operations.addTitle')"
    :description="$t('operations.addHint')"
    :close-label="$t('operations.close')"
    :width="520"
  >
    <form class="mt-5" @submit.prevent="save()">
      <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        <label class="block text-[13px] font-medium">
          {{ $t("operations.amount") }}
          <div class="relative mt-1.5">
            <input
              ref="amountInput"
              v-model="amount"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0"
              class="tabular h-10 w-full rounded-lg border border-line bg-bg-subtle pr-8 pl-3 text-[15px] font-semibold transition-colors outline-none placeholder:font-normal placeholder:text-text-faint focus:border-accent"
            />
            <span
              class="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-[13px] text-text-faint"
            >
              {{ currencySymbol(currency, settings.language) }}
            </span>
          </div>
        </label>
        <label class="block text-[13px] font-medium">
          {{ $t("operations.name") }}
          <input
            v-model="title"
            type="text"
            maxlength="100"
            autocomplete="off"
            :placeholder="$t('operations.namePlaceholder')"
            class="mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 text-[13.5px] transition-colors outline-none placeholder:text-text-faint focus:border-accent"
          />
        </label>
      </div>

      <div class="mt-5 text-[13px] font-medium">{{ $t("operations.category") }}</div>
      <CategoryPicker
        v-model="category"
        class="mt-2"
        :categories="operations.categories"
        :label="$t('operations.category')"
      />

      <Transition name="fade">
        <div
          v-if="duplicate"
          class="mt-5 flex gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3"
          role="alert"
        >
          <TriangleAlert class="mt-0.5 size-4.5 shrink-0 text-warning" aria-hidden="true" />
          <div class="text-[12.5px]">
            <div class="font-semibold text-text">{{ $t("operations.duplicateTitle") }}</div>
            <p class="mt-0.5 text-text-muted">
              {{
                $t("operations.duplicateText", {
                  time: formatOperationTime(duplicate.date, settings.language),
                  title: duplicate.title,
                })
              }}
            </p>
          </div>
        </div>
      </Transition>

      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

      <div class="mt-6 flex justify-end gap-2">
        <button
          type="button"
          class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="operations.addOpen = false"
        >
          {{ $t("operations.cancel") }}
        </button>
        <button
          v-if="duplicate"
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg bg-warning px-4 text-[13px] font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-45"
          @click="save(true)"
        >
          {{ $t("operations.duplicateConfirm") }}
        </button>
        <button
          v-else
          type="submit"
          :disabled="!canSave"
          class="inline-flex h-9 items-center rounded-lg bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {{ $t("operations.save") }}
        </button>
      </div>
    </form>
  </AppDialog>
</template>
