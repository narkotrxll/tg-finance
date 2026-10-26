<script setup lang="ts">
import { PiggyBank } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import type { Goal, Plans } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { currencySymbol, formatMoney } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useBudgetStore } from "../stores/budget";
import { usePlansStore } from "../stores/plans";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import ProgressBar from "./ProgressBar.vue";

/** A goal to look at, "new" for the add form, null when closed. */
const target = defineModel<Goal | "new" | null>({ required: true });
defineProps<{ jars: Plans["jars"] }>();

const plans = usePlansStore();
const budget = useBudgetStore();
const settings = useSettingsStore();

const name = ref("");
const amount = ref("");
const deposit = ref("");
const jarId = ref<number | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);
const confirmDelete = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);

const open = computed({
  get: () => target.value !== null,
  set: (value: boolean) => {
    if (!value) target.value = null;
  },
});
const goal = computed(() => (target.value !== null && target.value !== "new" ? target.value : null));
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number) => formatMoney(cents, currency.value, settings.language);
const share = computed(() => (goal.value && goal.value.target > 0 ? goal.value.current / goal.value.target : 0));
const canAdd = computed(() => name.value.trim() !== "" && parseAmountCents(amount.value) !== null && !busy.value);

watch(target, async (value, previous) => {
  const same = value !== null && value !== "new" && previous !== null && previous !== "new" && value.id === previous.id;
  if (same) return;
  error.value = null;
  confirmDelete.value = false;
  name.value = "";
  amount.value = "";
  deposit.value = "";
  jarId.value = value !== null && value !== "new" ? value.jarId : null;
  if (value === "new") {
    await nextTick();
    nameInput.value?.focus();
  }
});

async function run(action: () => Promise<unknown>, close = false): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await action();
    if (close) target.value = null;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

function add(): void {
  const cents = parseAmountCents(amount.value);
  if (cents === null || !canAdd.value) return;
  void run(() => plans.addGoal({ name: name.value, targetCents: cents, jarId: jarId.value }), true);
}

function putAside(): void {
  const cents = parseAmountCents(deposit.value);
  const current = goal.value;
  if (cents === null || !current) return;
  void run(async () => {
    await plans.updateGoal({ id: current.id, depositCents: cents });
    deposit.value = "";
  });
}

function chooseJar(id: number | null): void {
  jarId.value = id;
  const current = goal.value;
  if (current && current.jarId !== id) void run(() => plans.updateGoal({ id: current.id, jarId: id }));
}

function remove(): void {
  const current = goal.value;
  if (!current) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  void run(() => plans.deleteGoal(current.id), true);
}

const inputClass =
  "mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 text-[13.5px] transition-colors outline-none placeholder:text-text-faint focus:border-accent";
const chipClass = (active: boolean) =>
  [
    "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors",
    active
      ? "border-accent bg-accent-soft text-accent-text"
      : "border-line text-text-muted hover:bg-surface-2 hover:text-text",
  ].join(" ");
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="goal ? goal.name : $t('plans.newGoal')"
    :description="goal ? undefined : $t('plans.newGoalHint')"
    :close-label="$t('operations.close')"
    :width="480"
  >
    <!-- Which jar the goal follows; the same picker for a new goal and an existing one -->
    <template v-if="jars.length > 0">
      <div class="mt-5 text-[13px] font-medium">{{ $t("plans.jar") }}</div>
      <div class="mt-2 flex flex-wrap gap-2" role="radiogroup" :aria-label="$t('plans.jar')">
        <button
          type="button"
          role="radio"
          :aria-checked="jarId === null"
          :disabled="busy"
          :class="chipClass(jarId === null)"
          @click="chooseJar(null)"
        >
          {{ $t("plans.noJar") }}
        </button>
        <button
          v-for="jar in jars"
          :key="jar.id"
          type="button"
          role="radio"
          :aria-checked="jarId === jar.id"
          :disabled="busy"
          :class="chipClass(jarId === jar.id)"
          @click="chooseJar(jar.id)"
        >
          <PiggyBank class="size-3.5" aria-hidden="true" />
          {{ jar.name }}
        </button>
      </div>
    </template>

    <!-- A new goal -->
    <form v-if="!goal" class="mt-5" @submit.prevent="add">
      <div class="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
        <label class="block text-[13px] font-medium">
          {{ $t("plans.goalName") }}
          <input
            ref="nameInput"
            v-model="name"
            type="text"
            maxlength="60"
            autocomplete="off"
            :placeholder="$t('plans.goalNamePlaceholder')"
            :class="inputClass"
          />
        </label>
        <label class="block text-[13px] font-medium">
          {{ $t("plans.goalTarget") }}
          <div class="relative">
            <input
              v-model="amount"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0"
              :class="[inputClass, 'tabular pr-8 font-semibold']"
            />
            <span
              class="pointer-events-none absolute inset-y-0 right-3 mt-1.5 grid place-items-center text-[13px] text-text-faint"
            >
              {{ currencySymbol(currency, settings.language) }}
            </span>
          </div>
        </label>
      </div>
      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>
      <div class="mt-6 flex justify-end gap-2">
        <button
          type="button"
          class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="target = null"
        >
          {{ $t("operations.cancel") }}
        </button>
        <button
          type="submit"
          :disabled="!canAdd"
          class="inline-flex h-9 items-center rounded-lg bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {{ $t("plans.add") }}
        </button>
      </div>
    </form>

    <!-- An existing goal -->
    <template v-else>
      <div class="mt-5 flex items-baseline justify-between gap-3">
        <span class="selectable text-[22px] font-semibold tracking-[-0.02em]">{{ money(goal.current) }}</span>
        <span class="tabular text-[13px] text-text-muted">{{
          $t("plans.ofTarget", { amount: money(goal.target) })
        }}</span>
      </div>
      <div class="mt-2.5"><ProgressBar :value="goal.current" :max="goal.target" goal /></div>
      <p class="mt-2 text-[12.5px] text-text-muted">
        {{
          goal.current >= goal.target
            ? $t("plans.goalDone")
            : $t("plans.goalLeft", { amount: money(goal.target - goal.current), pct: Math.floor(share * 100) })
        }}
      </p>

      <form v-if="goal.jarId === null" class="mt-5 flex items-end gap-2" @submit.prevent="putAside">
        <label class="block flex-1 text-[13px] font-medium">
          {{ $t("plans.putAside") }}
          <input
            v-model="deposit"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="0"
            :class="[inputClass, 'tabular']"
          />
        </label>
        <button
          type="submit"
          :disabled="busy || parseAmountCents(deposit) === null"
          class="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
        >
          {{ $t("plans.putAsideButton") }}
        </button>
      </form>
      <p v-else class="mt-5 text-[12.5px] text-text-faint">{{ $t("plans.followsJar", { jar: goal.jar ?? "" }) }}</p>

      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>
      <div class="mt-6 flex justify-start">
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-45"
          :class="
            confirmDelete ? 'bg-danger-soft text-danger' : 'text-text-muted hover:bg-danger-soft hover:text-danger'
          "
          @click="remove"
        >
          {{ confirmDelete ? $t("plans.deleteSure") : $t("plans.delete") }}
        </button>
      </div>
    </template>
  </AppDialog>
</template>
