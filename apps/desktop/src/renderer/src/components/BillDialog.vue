<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from "reka-ui";
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { BILL_CATEGORIES, type Bill } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { billVisual, TONE_CLASSES } from "../lib/categories";
import { currencySymbol, formatDayMonth, formatMoney } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useBudgetStore } from "../stores/budget";
import { usePlansStore } from "../stores/plans";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import UiSegmented from "./UiSegmented.vue";

type Category = (typeof BILL_CATEGORIES)[number];

/** A bill to look at, "new" for the add form, null when closed. */
const target = defineModel<Bill | "new" | null>({ required: true });

const { t } = useI18n();
const plans = usePlansStore();
const budget = useBudgetStore();
const settings = useSettingsStore();

const name = ref("");
const amount = ref("");
const category = ref<Category>("housing");
const dueDay = ref("1");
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
const bill = computed(() => (target.value !== null && target.value !== "new" ? target.value : null));
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number) => formatMoney(cents, currency.value, settings.language);
const categories = computed(() =>
  BILL_CATEGORIES.map((value) => ({ value, label: t(`plans.billCategories.${value}`) }))
);
const day = computed(() => {
  const value = Number(dueDay.value);
  return Number.isInteger(value) && value >= 1 && value <= 31 ? value : null;
});
const canAdd = computed(
  () => name.value.trim() !== "" && parseAmountCents(amount.value) !== null && day.value !== null && !busy.value
);

watch(target, async (value, previous) => {
  // A refresh of the same bill (after a change) keeps the form as it is.
  const same = value !== null && value !== "new" && previous !== null && previous !== "new" && value.id === previous.id;
  if (same) return;
  error.value = null;
  confirmDelete.value = false;
  name.value = "";
  amount.value = "";
  category.value = "housing";
  dueDay.value = value !== null && value !== "new" ? String(value.dueDay ?? 1) : "1";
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
  if (cents === null || day.value === null || !canAdd.value) return;
  void run(
    () => plans.addBill({ name: name.value, amountCents: cents, category: category.value, dueDay: day.value! }),
    true
  );
}

const variable = computed({
  get: () => bill.value?.variable ?? false,
  set: (value: boolean) => {
    const current = bill.value;
    if (current) void run(() => plans.updateBill({ id: current.id, variable: value }));
  },
});

function saveDay(): void {
  const current = bill.value;
  if (current && day.value !== null && day.value !== current.dueDay) {
    void run(() => plans.updateBill({ id: current.id, dueDay: day.value! }));
  }
}

function remove(): void {
  const current = bill.value;
  if (!current) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  void run(() => plans.deleteBill(current.id), true);
}

const inputClass =
  "mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 text-[13.5px] transition-colors outline-none placeholder:text-text-faint focus:border-accent";
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="bill ? bill.name : $t('plans.newBill')"
    :description="bill ? undefined : $t('plans.newBillHint')"
    :close-label="$t('operations.close')"
    :width="500"
  >
    <!-- A new bill -->
    <form v-if="!bill" class="mt-5" @submit.prevent="add">
      <label class="block text-[13px] font-medium">
        {{ $t("plans.billName") }}
        <input
          ref="nameInput"
          v-model="name"
          type="text"
          maxlength="60"
          autocomplete="off"
          :placeholder="$t('plans.billNamePlaceholder')"
          :class="inputClass"
        />
      </label>
      <div class="mt-4 grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3">
        <label class="block text-[13px] font-medium">
          {{ $t("plans.billAmount") }}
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
        <label class="block text-[13px] font-medium">
          {{ $t("plans.dueDay") }}
          <input v-model="dueDay" type="number" min="1" max="31" :class="[inputClass, 'tabular']" />
        </label>
      </div>
      <div class="mt-4 text-[13px] font-medium">{{ $t("plans.billCategory") }}</div>
      <UiSegmented v-model="category" class="mt-2" :options="categories" :label="$t('plans.billCategory')" />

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

    <!-- An existing bill -->
    <template v-else>
      <div class="mt-4 flex items-center gap-4">
        <div
          class="grid size-12 shrink-0 place-items-center rounded-2xl"
          :class="TONE_CLASSES[billVisual(bill.category).tone]"
        >
          <component :is="billVisual(bill.category).icon" class="size-5.5" aria-hidden="true" />
        </div>
        <div class="min-w-0">
          <div class="selectable text-[24px] leading-tight font-semibold tracking-[-0.02em]">
            {{ bill.variable ? $t("plans.about", { amount: money(bill.amount) }) : money(bill.amount) }}
          </div>
          <div class="mt-0.5 text-[12.5px] text-text-muted">
            {{
              bill.paidThisMonth === null
                ? $t("plans.inCardBalance")
                : bill.paidThisMonth
                  ? $t("plans.nextOn", { date: formatDayMonth(bill.nextDate, settings.language) })
                  : $t(bill.overdue ? "plans.overdueSince" : "plans.dueOn", {
                      date: formatDayMonth(bill.nextDate, settings.language),
                    })
            }}
          </div>
        </div>
      </div>
      <ul class="mt-4 space-y-1 text-[12.5px] text-text-muted">
        <li v-if="bill.paidAmount > 0">
          {{ $t("plans.paidOf", { paid: money(bill.paidAmount), amount: money(bill.amount) }) }}
        </li>
        <li v-if="bill.variable && bill.typedAmount !== bill.amount">
          {{ $t("plans.typedAmount", { amount: money(bill.typedAmount) }) }}
        </li>
        <li v-if="bill.totalBalance">{{ $t("plans.debtLeft", { amount: money(bill.totalBalance) }) }}</li>
        <li v-if="bill.learnedMerchants > 0">
          {{ $t("plans.learned", { n: bill.learnedMerchants }, bill.learnedMerchants) }}
        </li>
      </ul>

      <template v-if="bill.source !== 'credit_limit'">
        <div class="mt-5 flex items-start justify-between gap-4 rounded-xl border border-line px-4 py-3">
          <div>
            <div class="text-[13px] font-medium">{{ $t("plans.variable") }}</div>
            <p class="mt-0.5 text-[12px] text-text-muted">{{ $t("plans.variableHint") }}</p>
          </div>
          <SwitchRoot
            v-model="variable"
            :disabled="busy"
            :aria-label="$t('plans.variable')"
            class="relative mt-0.5 h-5.5 w-9.5 shrink-0 rounded-full bg-surface-3 transition-colors data-[state=checked]:bg-accent"
          >
            <SwitchThumb
              class="block size-4.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]"
            />
          </SwitchRoot>
        </div>

        <form class="mt-3 flex items-end gap-2" @submit.prevent="saveDay">
          <label class="block w-28 text-[13px] font-medium">
            {{ $t("plans.dueDay") }}
            <input v-model="dueDay" type="number" min="1" max="31" :class="[inputClass, 'tabular']" />
          </label>
          <button
            v-if="day !== null && day !== bill.dueDay"
            type="submit"
            :disabled="busy"
            class="inline-flex h-10 items-center rounded-lg border border-line px-4 text-[13px] font-medium transition-colors hover:bg-surface-2"
          >
            {{ $t("plans.save") }}
          </button>
        </form>
        <p class="mt-4 text-[12px] text-text-faint">{{ $t("plans.howLinked") }}</p>
      </template>

      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

      <div class="mt-6 flex items-center justify-between gap-2">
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
        <button
          v-if="bill.paidThisMonth === false"
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
          @click="run(() => plans.markBillPaid(bill!.id), true)"
        >
          {{ $t("plans.markPaid") }}
        </button>
      </div>
    </template>
  </AppDialog>
</template>
