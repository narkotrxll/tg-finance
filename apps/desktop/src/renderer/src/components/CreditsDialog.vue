<script setup lang="ts">
import { Check } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import type { DebtCandidate } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { formatMoney } from "../lib/format";
import { useBudgetStore } from "../stores/budget";
import { usePlansStore } from "../stores/plans";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";

/** Credits and instalments found in the card payments, to add as debts in one go. */
const open = defineModel<boolean>("open", { required: true });

const plans = usePlansStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
const money = (cents: number) => formatMoney(cents, budget.summary?.currency ?? "UAH", settings.language, true);

const found = ref<DebtCandidate[] | null>(null);
const chosen = ref(new Set<string>());
const busy = ref(false);
const error = ref<string | null>(null);

watch(open, async (isOpen) => {
  if (!isOpen) return;
  found.value = null;
  error.value = null;
  try {
    const items = await plans.findCredits();
    found.value = items;
    chosen.value = new Set(items.filter((i) => !i.added).map((i) => i.id));
  } catch (failure) {
    found.value = [];
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  }
});

function toggle(item: DebtCandidate): void {
  if (item.added) return;
  const next = new Set(chosen.value);
  if (next.has(item.id)) next.delete(item.id);
  else next.add(item.id);
  chosen.value = next;
}

const fresh = computed(() => found.value?.filter((i) => !i.added) ?? []);

async function add(): Promise<void> {
  if (chosen.value.size === 0 || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await plans.addCredits([...chosen.value]);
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
    :title="$t('debts.findTitle')"
    :description="$t('debts.findHint')"
    :close-label="$t('operations.close')"
    :width="520"
  >
    <div v-if="found === null" class="mt-5 space-y-2" aria-busy="true">
      <div class="skeleton h-14 rounded-xl" />
      <div class="skeleton h-14 rounded-xl" />
    </div>
    <p v-else-if="found.length === 0 && !error" class="mt-5 text-[13px] text-text-muted">
      {{ $t("debts.nothingFound") }}
    </p>
    <ul v-else class="mt-5 space-y-2">
      <li v-for="item in found" :key="item.id">
        <button
          type="button"
          role="checkbox"
          :aria-checked="item.added || chosen.has(item.id)"
          :disabled="item.added"
          class="flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:opacity-60"
          :class="chosen.has(item.id) ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2'"
          @click="toggle(item)"
        >
          <span
            class="grid size-5 shrink-0 place-items-center rounded-md border"
            :class="item.added || chosen.has(item.id) ? 'border-accent bg-accent text-on-accent' : 'border-line'"
          >
            <Check v-if="item.added || chosen.has(item.id)" class="size-3.5" aria-hidden="true" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-[13.5px] font-medium">{{ item.name }}</div>
            <div class="truncate text-[12px] text-text-faint">
              {{
                [item.added ? $t("debts.alreadyAdded") : $t("debts.dueDay", { day: item.dueDay }), item.card]
                  .filter(Boolean)
                  .join(" · ")
              }}
            </div>
          </div>
          <div class="shrink-0 text-right">
            <div class="tabular text-[13.5px] font-semibold">
              {{ $t("debts.monthly", { amount: money(item.monthly) }) }}
            </div>
            <div v-if="item.balance" class="tabular text-[11.5px] text-text-faint">
              {{ $t("debts.left", { amount: money(item.balance) }) }}
            </div>
          </div>
        </button>
      </li>
    </ul>

    <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>
    <div class="mt-6 flex justify-end gap-2">
      <button
        type="button"
        class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
        @click="open = false"
      >
        {{ fresh.length > 0 ? $t("operations.cancel") : $t("operations.close") }}
      </button>
      <button
        v-if="fresh.length > 0"
        type="button"
        :disabled="chosen.size === 0 || busy"
        class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
        @click="add"
      >
        {{ $t("debts.addChosen", chosen.size) }}
      </button>
    </div>
  </AppDialog>
</template>
