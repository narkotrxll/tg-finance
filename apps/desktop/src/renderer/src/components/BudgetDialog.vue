<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import {
  PAYDAY_SCHEDULES,
  SAVINGS_MODES,
  type BudgetSettings,
  type BudgetSettingsInput,
  type Payday,
} from "@shared/domain";
import { call, errorCode } from "../api";
import { errorText } from "../i18n";
import { currencySymbol, localDay } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";

/** Income, payday, savings mode and time zone of the budget, all in one form. */
const open = defineModel<boolean>("open", { required: true });
const props = defineProps<{ current: BudgetSettings | null }>();
const emit = defineEmits<{ saved: [] }>();

const { t } = useI18n();
const settings = useSettingsStore();

const income = ref("");
const savings = ref("");
const schedule = ref<Payday["type"]>("monthly");
const day = ref(1);
const firstDay = ref(15);
const secondDay = ref(0);
const anchor = ref(localDay(new Date()));
const mode = ref<BudgetSettingsInput["savingsMode"]>("normal");
const customLimit = ref("");
const timezone = ref("Europe/Kyiv");
const busy = ref(false);
const error = ref<string | null>(null);

const asText = (cents: number | null) => (cents ? String(cents / 100) : "");
watch(open, (isOpen) => {
  const current = props.current;
  if (!isOpen || !current) return;
  error.value = null;
  income.value = asText(current.monthlyIncomeCents);
  savings.value = asText(current.monthlySavingsCents);
  schedule.value = current.payday.type;
  if (current.payday.type === "monthly") day.value = current.payday.day;
  if (current.payday.type === "twice_monthly") {
    firstDay.value = current.payday.first;
    secondDay.value = current.payday.second;
  }
  if (current.payday.type === "biweekly") anchor.value = current.payday.anchor;
  mode.value = current.savingsMode;
  customLimit.value = asText(current.customDailyLimitCents);
  timezone.value = current.timezone;
});

const schedules = computed(() => PAYDAY_SCHEDULES.map((value) => ({ value, label: t(`budget.schedules.${value}`) })));
const days = Array.from({ length: 31 }, (_, i) => i + 1);
// Every zone the system knows, with the current one kept even if it is an old alias.
const zones = computed(() => {
  const all = Intl.supportedValuesOf("timeZone");
  return all.includes(timezone.value) ? all : [timezone.value, ...all];
});
const symbol = computed(() => currencySymbol(props.current?.currency ?? "UAH", settings.language));

/** Empty means zero; anything else has to be an amount. */
const optionalCents = (text: string) => (text.trim() === "" ? 0 : parseAmountCents(text));
const incomeCents = computed(() => optionalCents(income.value));
const savingsCents = computed(() => optionalCents(savings.value));
const customCents = computed(() => parseAmountCents(customLimit.value));

const payday = computed((): Payday => {
  switch (schedule.value) {
    case "monthly":
      return { type: "monthly", day: day.value };
    case "twice_monthly":
      return { type: "twice_monthly", first: firstDay.value, second: secondDay.value };
    case "biweekly":
      return { type: "biweekly", anchor: anchor.value };
    default:
      return { type: "last_day" };
  }
});
const valid = computed(
  () =>
    incomeCents.value !== null &&
    savingsCents.value !== null &&
    (mode.value !== "custom" || customCents.value !== null) &&
    (schedule.value !== "biweekly" || /^\d{4}-\d{2}-\d{2}$/.test(anchor.value))
);

async function save(): Promise<void> {
  if (!valid.value || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await call("budget:saveSettings", {
      monthlyIncomeCents: incomeCents.value!,
      monthlySavingsCents: savingsCents.value!,
      payday: payday.value,
      savingsMode: mode.value,
      customDailyLimitCents: mode.value === "custom" ? customCents.value : null,
      timezone: timezone.value,
    });
    emit("saved");
    open.value = false;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

const inputClass =
  "mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 text-[13.5px] transition-colors outline-none placeholder:text-text-faint focus:border-accent";
const selectClass =
  "mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-2.5 text-[13.5px] outline-none focus:border-accent";
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="$t('budget.dialogTitle')"
    :description="$t('budget.dialogHint')"
    :close-label="$t('operations.close')"
    :width="560"
  >
    <form class="mt-5 max-h-[64vh] overflow-y-auto pr-1" @submit.prevent="save">
      <div class="grid grid-cols-2 gap-3">
        <label class="block text-[13px] font-medium">
          {{ $t("budget.income") }}
          <span class="relative block">
            <input
              v-model="income"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              :aria-invalid="incomeCents === null"
              :class="[inputClass, 'tabular pr-8', incomeCents === null ? 'border-danger' : '']"
            />
            <span class="pointer-events-none absolute inset-y-0 right-3 mt-1.5 grid place-items-center text-text-faint">
              {{ symbol }}
            </span>
          </span>
        </label>
        <label class="block text-[13px] font-medium">
          {{ $t("budget.savings") }}
          <span class="relative block">
            <input
              v-model="savings"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0"
              :aria-invalid="savingsCents === null"
              :class="[inputClass, 'tabular pr-8', savingsCents === null ? 'border-danger' : '']"
            />
            <span class="pointer-events-none absolute inset-y-0 right-3 mt-1.5 grid place-items-center text-text-faint">
              {{ symbol }}
            </span>
          </span>
        </label>
      </div>
      <p class="mt-1.5 text-[12px] text-text-faint">
        {{ current?.mode === "balance" ? $t("budget.incomeHint") : $t("budget.savingsHint") }}
      </p>

      <div class="mt-5 text-[13px] font-medium">{{ $t("budget.payday") }}</div>
      <div class="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" :aria-label="$t('budget.payday')">
        <button
          v-for="option in schedules"
          :key="option.value"
          type="button"
          role="radio"
          :aria-checked="schedule === option.value"
          class="h-9 rounded-lg border px-3 text-left text-[13px] font-medium transition-colors"
          :class="
            schedule === option.value
              ? 'border-accent bg-accent-soft'
              : 'border-line text-text-muted hover:bg-surface-2'
          "
          @click="schedule = option.value"
        >
          {{ option.label }}
        </button>
      </div>
      <div class="mt-3 grid grid-cols-2 gap-3">
        <label v-if="schedule === 'monthly'" class="block text-[12.5px] text-text-muted">
          {{ $t("budget.day") }}
          <select v-model.number="day" :class="selectClass">
            <option v-for="d in days" :key="d" :value="d">{{ d }}</option>
          </select>
        </label>
        <template v-if="schedule === 'twice_monthly'">
          <label class="block text-[12.5px] text-text-muted">
            {{ $t("budget.firstDay") }}
            <select v-model.number="firstDay" :class="selectClass">
              <option v-for="d in days" :key="d" :value="d">{{ d }}</option>
            </select>
          </label>
          <label class="block text-[12.5px] text-text-muted">
            {{ $t("budget.secondDay") }}
            <select v-model.number="secondDay" :class="selectClass">
              <option :value="0">{{ $t("budget.lastDay") }}</option>
              <option v-for="d in days" :key="d" :value="d">{{ d }}</option>
            </select>
          </label>
        </template>
        <label v-if="schedule === 'biweekly'" class="block text-[12.5px] text-text-muted">
          {{ $t("budget.anchor") }}
          <input v-model="anchor" type="date" :class="inputClass" />
        </label>
      </div>

      <div class="mt-5 text-[13px] font-medium">{{ $t("budget.mode") }}</div>
      <div class="mt-1.5 grid grid-cols-2 gap-2" role="radiogroup" :aria-label="$t('budget.mode')">
        <button
          v-for="value in SAVINGS_MODES"
          :key="value"
          type="button"
          role="radio"
          :aria-checked="mode === value"
          class="rounded-xl border px-3.5 py-2.5 text-left transition-colors"
          :class="mode === value ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2'"
          @click="mode = value"
        >
          <div class="text-[13px] font-semibold">{{ $t(`budget.modes.${value}`) }}</div>
          <div class="mt-0.5 text-[11.5px] text-text-muted">{{ $t(`budget.modeHints.${value}`) }}</div>
        </button>
      </div>
      <label v-if="mode === 'custom'" class="mt-3 block w-1/2 pr-1.5 text-[12.5px] text-text-muted">
        {{ $t("budget.customLimit") }}
        <span class="relative block">
          <input
            v-model="customLimit"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            :aria-invalid="customCents === null"
            :class="[inputClass, 'tabular pr-8']"
          />
          <span class="pointer-events-none absolute inset-y-0 right-3 mt-1.5 grid place-items-center text-text-faint">
            {{ symbol }}
          </span>
        </span>
      </label>

      <label class="mt-5 block text-[13px] font-medium">
        {{ $t("budget.timezone") }}
        <select v-model="timezone" :class="selectClass">
          <option v-for="zone in zones" :key="zone" :value="zone">{{ zone }}</option>
        </select>
      </label>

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
          :disabled="!valid || busy"
          class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
        >
          {{ $t("budget.save") }}
        </button>
      </div>
    </form>
  </AppDialog>
</template>
