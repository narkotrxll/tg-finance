<script setup lang="ts">
import { Landmark, ScanSearch } from "@lucide/vue";
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import { DEBT_STRATEGIES, type DebtPlan, type DebtStrategy } from "@shared/domain";
import { FORMAT_LOCALES } from "@shared/language";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { currencySymbol, formatMoney } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useBudgetStore } from "../stores/budget";
import { usePlansStore } from "../stores/plans";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import CreditsDialog from "./CreditsDialog.vue";
import UiSegmented from "./UiSegmented.vue";

/** Debts in the order to pay them off, and what the daily limit gains as each one closes. */
const { t } = useI18n();
const plans = usePlansStore();
const budget = useBudgetStore();
const settings = useSettingsStore();

const plan = computed(() => plans.debts);
const lang = computed(() => settings.language);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number) => formatMoney(cents, currency.value, lang.value, true);

const strategies = computed(() => DEBT_STRATEGIES.map((value) => ({ value, label: t(`debts.strategies.${value}`) })));
const strategy = computed({
  get: () => plans.strategy,
  set: (value: DebtStrategy) => void plans.setStrategy(value).catch(() => {}),
});

/** "березень 2027": the month and the year, without the "р." a full date carries. */
function monthYear(iso: string): string {
  const parts = new Intl.DateTimeFormat(FORMAT_LOCALES[lang.value], { month: "long", year: "numeric" }).formatToParts(
    new Date(iso)
  );
  return parts
    .filter((p) => p.type === "month" || p.type === "year")
    .map((p) => p.value)
    .join(" ");
}

type Debt = DebtPlan["debts"][number];
const boostAfter = (index: number) => plan.value?.steps[index]?.dailyBoost ?? 0;

function subtitle(debt: Debt): string {
  const monthly = t("debts.monthly", { amount: money(debt.monthly) });
  if (debt.creditLimit) return t("debts.creditLimit");
  if (debt.monthsLeft === null || debt.paidOffBy === null) return `${monthly} · ${t("debts.noBalance")}`;
  return `${monthly} · ${t("debts.lastPayment", { date: monthYear(debt.paidOffBy) })}`;
}

// Setting what is left on a debt.
const editing = ref<Debt | null>(null);
const balance = ref("");
const balanceInput = ref<HTMLInputElement | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);
const balanceCents = computed(() => parseAmountCents(balance.value));
const editOpen = computed({
  get: () => editing.value !== null,
  set: (open: boolean) => {
    if (!open) editing.value = null;
  },
});

async function edit(debt: Debt): Promise<void> {
  editing.value = debt;
  balance.value = debt.balance ? String(debt.balance / 100) : "";
  error.value = null;
  await nextTick();
  balanceInput.value?.focus();
}

async function saveBalance(): Promise<void> {
  const debt = editing.value;
  if (!debt || balanceCents.value === null || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    await plans.setDebtBalance(debt.id, balanceCents.value);
    editing.value = null;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

const finding = ref(false);
const findClass =
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line px-3.5 text-[13px] font-medium text-text transition-colors hover:bg-surface-2";
</script>

<template>
  <section class="rise-in rounded-2xl border border-line bg-surface" style="--stagger: 2">
    <header class="flex items-start justify-between gap-4 px-5 pt-4 pb-1">
      <div class="min-w-0">
        <h2 class="text-[13.5px] font-semibold">{{ $t("debts.title") }}</h2>
        <p v-if="plan" class="mt-0.5 text-[12px] text-text-faint">{{ $t(`debts.strategyHints.${plan.strategy}`) }}</p>
      </div>
      <UiSegmented v-if="plan" v-model="strategy" :options="strategies" :label="$t('debts.strategy')" />
    </header>

    <div v-if="!plan" class="flex items-center gap-4 px-5 pt-3 pb-4">
      <div class="grid size-11 shrink-0 place-items-center rounded-2xl bg-surface-2 text-text-muted">
        <Landmark class="size-5" aria-hidden="true" />
      </div>
      <p class="min-w-0 flex-1 text-[13px] text-text-muted">{{ $t("debts.empty") }}</p>
      <button type="button" :class="findClass" @click="finding = true">
        <ScanSearch class="size-4" aria-hidden="true" />
        {{ $t("debts.find") }}
      </button>
    </div>

    <template v-else>
      <ol class="mt-2">
        <li v-for="(debt, index) in plan.debts" :key="debt.id" class="border-t border-line">
          <button
            type="button"
            class="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2/60"
            :aria-label="$t('debts.editOf', { name: debt.name })"
            @click="edit(debt)"
          >
            <span
              class="tabular grid size-7 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold text-text-muted"
            >
              {{ index + 1 }}
            </span>
            <div class="min-w-0 flex-1">
              <div class="truncate text-[13.5px] font-medium">{{ debt.name }}</div>
              <div class="truncate text-[12px] text-text-faint">{{ subtitle(debt) }}</div>
            </div>
            <div class="shrink-0 text-right">
              <div v-if="debt.balance !== null" class="tabular text-[13.5px] font-semibold">
                {{ money(debt.balance) }}
              </div>
              <div v-else class="text-[12.5px] font-medium text-accent-text">{{ $t("debts.setBalance") }}</div>
              <div v-if="boostAfter(index) > 0" class="tabular text-[11.5px] text-success">
                {{ $t("debts.boost", { amount: money(boostAfter(index)) }) }}
              </div>
            </div>
          </button>
        </li>
      </ol>
      <div class="flex items-center gap-4 border-t border-line px-5 py-3">
        <p class="min-w-0 flex-1 text-[12.5px] text-text-muted">
          <span v-if="plan.totalBalance > 0" class="font-medium text-text">
            {{ $t("debts.total", { amount: money(plan.totalBalance) }) }}.
          </span>
          {{ $t("debts.freeAll", { amount: money(plan.freeDaily), monthly: money(plan.totalMonthly) }) }}
        </p>
        <button type="button" :class="findClass" @click="finding = true">
          <ScanSearch class="size-4" aria-hidden="true" />
          {{ $t("debts.find") }}
        </button>
      </div>
    </template>

    <AppDialog
      v-model:open="editOpen"
      :title="editing?.name ?? ''"
      :description="$t('debts.balanceHint')"
      :close-label="$t('operations.close')"
      :width="400"
    >
      <form class="mt-5" @submit.prevent="saveBalance">
        <label class="block text-[13px] font-medium">
          {{ $t("debts.balance") }}
          <span class="relative block">
            <input
              ref="balanceInput"
              v-model="balance"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              :aria-invalid="balance !== '' && balanceCents === null"
              class="tabular mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 pr-8 text-[13.5px] outline-none focus:border-accent"
            />
            <span class="pointer-events-none absolute inset-y-0 right-3 mt-1.5 grid place-items-center text-text-faint">
              {{ currencySymbol(currency, lang) }}
            </span>
          </span>
        </label>
        <p v-if="editing" class="mt-1.5 text-[12px] text-text-faint">
          {{ $t("debts.monthly", { amount: money(editing.monthly) }) }}
        </p>
        <p v-if="error" class="mt-3 text-[12.5px] text-danger" role="alert">{{ error }}</p>
        <div class="mt-6 flex justify-end gap-2">
          <button
            type="button"
            class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            @click="editing = null"
          >
            {{ $t("operations.cancel") }}
          </button>
          <button
            type="submit"
            :disabled="balanceCents === null || busy"
            class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
          >
            {{ $t("plans.save") }}
          </button>
        </div>
      </form>
    </AppDialog>
    <CreditsDialog v-model:open="finding" />
  </section>
</template>
