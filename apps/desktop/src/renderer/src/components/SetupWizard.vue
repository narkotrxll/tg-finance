<script setup lang="ts">
import { ArrowLeft, Bot, ChevronRight, CreditCard, FolderOpen, Info, Sparkles } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { CURRENCIES, type CreateBudgetInput, type Currency } from "@shared/domain";
import { call, errorCode } from "../api";
import { errorText } from "../i18n";
import { useBankStore } from "../stores/bank";
import { useBudgetStore } from "../stores/budget";
import LogoMark from "./LogoMark.vue";
import UiSegmented from "./UiSegmented.vue";

type Step = "choose" | "income" | "bot";
type PaydayType = CreateBudgetInput["payday"]["type"];

const { t } = useI18n();
const budget = useBudgetStore();
const bank = useBankStore();

const step = ref<Step>("choose");
const busy = ref(false);
const error = ref<string | null>(null);

const income = ref("");
const currency = ref<Currency>("UAH");
const paydayType = ref<PaydayType>("monthly");
const paydayDay = ref(1);

const currencies = CURRENCIES.map((value) => ({ value, label: value }));
const paydayTypes = computed(() => [
  { value: "monthly" as const, label: t("setup.paydayMonthly") },
  { value: "last_day" as const, label: t("setup.paydayLastDay") },
]);

/** Accepts "48 000", "48000,50" and "48000.5"; the budget is kept in minor units. */
const incomeCents = computed(() => {
  const normalized = income.value.replace(/[\s ]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  return cents > 0 ? cents : null;
});
const dayValid = computed(() => Number.isInteger(paydayDay.value) && paydayDay.value >= 1 && paydayDay.value <= 31);
const canFinish = computed(
  () => incomeCents.value !== null && (paydayType.value === "last_day" || dayValid.value) && !busy.value
);

// Monobank first: with real balances the limit is right from day one.
const startOptions = computed(() => [
  {
    step: "monobank" as const,
    icon: CreditCard,
    title: t("setup.monobank"),
    text: t("setup.monobankText"),
    recommended: true,
  },
  { step: "income" as const, icon: Sparkles, title: t("setup.fresh"), text: t("setup.freshText"), recommended: false },
  { step: "bot" as const, icon: Bot, title: t("setup.fromBot"), text: t("setup.fromBotText"), recommended: false },
]);

function start(option: "monobank" | Step): void {
  if (option === "monobank") bank.connectOpen = true;
  else go(option);
}

function go(next: Step): void {
  error.value = null;
  step.value = next;
}

async function run(action: () => Promise<boolean>): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    if (await action()) await budget.refresh();
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

function finish(): void {
  const monthlyIncomeCents = incomeCents.value;
  if (monthlyIncomeCents === null || !canFinish.value) return;
  const payday: CreateBudgetInput["payday"] =
    paydayType.value === "monthly" ? { type: "monthly", day: paydayDay.value } : { type: "last_day" };
  void run(async () => {
    await call("setup:createBudget", { monthlyIncomeCents, payday, currency: currency.value });
    return true;
  });
}

function pickBotDatabase(): void {
  void run(async () => (await call("setup:connectBotDatabase")).connected);
}
</script>

<template>
  <div class="rise-in mx-auto max-w-[620px] rounded-2xl border border-line bg-surface px-8 py-9">
    <Transition name="page" mode="out-in">
      <!-- 1. How to start -->
      <div v-if="step === 'choose'" key="choose">
        <div class="flex flex-col items-center text-center">
          <LogoMark :size="52" />
          <h2 class="mt-5 text-[19px] font-semibold tracking-[-0.015em]">{{ $t("setup.welcome") }}</h2>
          <p class="mt-1.5 text-[13.5px] text-text-muted">{{ $t("setup.welcomeText") }}</p>
        </div>
        <div class="mt-7 grid gap-3">
          <button
            v-for="(option, index) in startOptions"
            :key="option.step"
            type="button"
            class="rise-in group flex items-center gap-4 rounded-xl border border-line bg-bg-subtle px-4 py-4 text-left transition-[border-color,background-color,transform] duration-150 hover:-translate-y-px hover:border-accent/50 hover:bg-surface-2"
            :style="{ '--stagger': index + 1 }"
            @click="start(option.step)"
          >
            <div class="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
              <component :is="option.icon" class="size-5" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2 text-[14px] font-semibold">
                {{ option.title }}
                <span
                  v-if="option.recommended"
                  class="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-text"
                >
                  {{ $t("setup.recommended") }}
                </span>
              </div>
              <div class="mt-0.5 text-[12.5px] text-text-muted">{{ option.text }}</div>
            </div>
            <ChevronRight
              class="size-4.5 shrink-0 text-text-faint transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-accent-text"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <!-- 2a. Income and payday -->
      <form v-else-if="step === 'income'" key="income" @submit.prevent="finish">
        <h2 class="text-[17px] font-semibold tracking-[-0.01em]">{{ $t("setup.incomeTitle") }}</h2>

        <label class="mt-5 block text-[13px] font-medium" for="setup-income">{{ $t("setup.incomeLabel") }}</label>
        <div class="mt-2 flex items-center gap-3">
          <input
            id="setup-income"
            v-model="income"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="40 000"
            class="tabular h-10 min-w-0 flex-1 rounded-lg border border-line bg-bg-subtle px-3 text-[15px] font-semibold transition-colors outline-none placeholder:font-normal placeholder:text-text-faint focus:border-accent"
          />
          <UiSegmented v-model="currency" :options="currencies" :label="$t('setup.currency')" />
        </div>

        <div class="mt-5 text-[13px] font-medium">{{ $t("setup.paydayLabel") }}</div>
        <div class="mt-2 flex flex-wrap items-center gap-3">
          <UiSegmented v-model="paydayType" :options="paydayTypes" :label="$t('setup.paydayLabel')" />
          <Transition name="fade">
            <label v-if="paydayType === 'monthly'" class="flex items-center gap-2 text-[12.5px] text-text-muted">
              {{ $t("setup.paydayDay") }}
              <input
                v-model.number="paydayDay"
                type="number"
                min="1"
                max="31"
                class="tabular h-8 w-14 [appearance:textfield] rounded-lg border border-line bg-bg-subtle px-2 text-center text-[13.5px] font-semibold text-text outline-none focus:border-accent"
                :class="dayValid ? '' : 'border-danger'"
              />
            </label>
          </Transition>
        </div>

        <p class="mt-6 flex gap-2 rounded-xl bg-surface-2 px-3.5 py-3 text-[12.5px] text-text-muted">
          <Info class="mt-px size-4 shrink-0 text-text-faint" aria-hidden="true" />
          {{ $t("setup.incomeHint") }}
        </p>

        <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

        <div class="mt-6 flex items-center justify-between">
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            @click="go('choose')"
          >
            <ArrowLeft class="size-4" aria-hidden="true" />
            {{ $t("setup.back") }}
          </button>
          <button
            type="submit"
            :disabled="!canFinish"
            class="inline-flex h-9 items-center rounded-lg bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors duration-150 hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {{ $t("setup.finish") }}
          </button>
        </div>
      </form>

      <!-- 2b. The bot's database -->
      <div v-else key="bot">
        <h2 class="text-[17px] font-semibold tracking-[-0.01em]">{{ $t("setup.botTitle") }}</h2>
        <p class="mt-2 text-[13.5px] text-text-muted">{{ $t("setup.botText") }}</p>

        <div
          class="mt-5 flex items-center gap-3 rounded-xl border border-dashed border-line-strong bg-bg-subtle px-4 py-4"
        >
          <div class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
            <FolderOpen class="size-4.5" aria-hidden="true" />
          </div>
          <code class="selectable min-w-0 flex-1 truncate text-[12.5px] text-text-muted">…/data/finance.db</code>
          <button
            type="button"
            :disabled="busy"
            class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors duration-150 hover:bg-accent-hover disabled:opacity-45"
            @click="pickBotDatabase"
          >
            {{ $t("setup.botPick") }}
          </button>
        </div>

        <p class="mt-4 flex gap-2 text-[12.5px] text-text-faint">
          <Info class="mt-px size-4 shrink-0" aria-hidden="true" />
          {{ $t("setup.botSameComputer") }}
        </p>

        <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

        <div class="mt-6">
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            @click="go('choose')"
          >
            <ArrowLeft class="size-4" aria-hidden="true" />
            {{ $t("setup.back") }}
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>
