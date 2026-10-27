<script setup lang="ts">
import { CircleCheck, Hourglass, TriangleAlert } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { ImpulseCheck, ImpulseDecision, Operation } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { currencySymbol, formatMoney, formatOperationTime } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { memberLabel } from "../lib/family";
import { useBudgetStore } from "../stores/budget";
import { useFamilyStore } from "../stores/family";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import CategoryPicker from "./CategoryPicker.vue";
import UiSegmented from "./UiSegmented.vue";

const { t } = useI18n();
const operations = useOperationsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
const family = useFamilyStore();

/** Money received outside the cards instead of a purchase. */
const kind = ref<"expense" | "income">("expense");
const kinds = computed(() =>
  (["expense", "income"] as const).map((value) => ({ value, label: t(`operations.addKinds.${value}`) }))
);
const income = computed(() => kind.value === "income");
const amount = ref("");
const title = ref("");
const category = ref("general");
/** Who paid, in a shared budget; the owner unless picked. */
const payer = ref<string | null>(null);
const payers = computed(() => family.payers.map((m) => ({ value: m.id, label: memberLabel(m, t) })));
const busy = ref(false);
const error = ref<string | null>(null);
/** A card payment with the same amount: shown once, then "add anyway" records it. */
const duplicate = ref<Operation | null>(null);
/** Over what is left for today: shown once, then the person picks what to do. */
const check = ref<ImpulseCheck | null>(null);
/** Not bought: the dialog says how much was kept before it closes. */
const kept = ref<number | null>(null);
const amountInput = ref<HTMLInputElement | null>(null);

const amountCents = computed(() => parseAmountCents(amount.value));
const canSave = computed(() => amountCents.value !== null && title.value.trim() !== "" && !busy.value);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number) => formatMoney(cents, currency.value, settings.language, true);

watch(
  () => operations.addOpen,
  async (open) => {
    if (!open) return;
    kind.value = "expense";
    amount.value = "";
    title.value = "";
    category.value = "general";
    // The member picked in the operations filter is the likely payer.
    payer.value = operations.member ?? family.payers[0]?.id ?? null;
    error.value = null;
    duplicate.value = null;
    check.value = null;
    kept.value = null;
    if (operations.categories.length === 0) await operations.refresh().catch(() => {});
    await nextTick();
    amountInput.value?.focus();
  }
);
// Changing the amount or name makes it a new question.
watch([amount, title, kind], () => {
  duplicate.value = null;
  check.value = null;
});

async function save(force = false, impulse?: ImpulseDecision): Promise<void> {
  const cents = amountCents.value;
  if (cents === null || !canSave.value) return;
  busy.value = true;
  error.value = null;
  try {
    const result = await operations.add({
      amountCents: cents,
      title: title.value,
      category: category.value,
      income: income.value,
      // Once past the duplicate question, it stays answered for the impulse one.
      force: force || duplicate.value !== null,
      impulse,
      memberId: family.payers.length > 0 && payer.value ? payer.value : undefined,
    });
    if (result.status === "duplicate") {
      duplicate.value = result.duplicate;
      return;
    }
    if (result.status === "overLimit") {
      check.value = result.check;
      return;
    }
    if (result.status === "skipped") {
      kept.value = result.amount;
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
    :title="income ? $t('operations.addIncomeTitle') : $t('operations.addTitle')"
    :description="
      income
        ? budget.summary?.mode === 'balance'
          ? $t('operations.incomeHintBalance')
          : $t('operations.incomeHintIncome')
        : $t('operations.addHint')
    "
    :close-label="$t('operations.close')"
    :width="520"
  >
    <form class="mt-5" @submit.prevent="save()">
      <UiSegmented v-model="kind" :options="kinds" :label="$t('operations.addTitle')" class="mb-4" />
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
          {{ income ? $t("operations.incomeFrom") : $t("operations.name") }}
          <input
            v-model="title"
            type="text"
            maxlength="100"
            autocomplete="off"
            :placeholder="income ? $t('operations.incomePlaceholder') : $t('operations.namePlaceholder')"
            class="mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 text-[13.5px] transition-colors outline-none placeholder:text-text-faint focus:border-accent"
          />
        </label>
      </div>

      <template v-if="payers.length > 0 && payer">
        <div class="mt-5 text-[13px] font-medium">{{ $t("family.payer") }}</div>
        <UiSegmented v-model="payer" :options="payers" :label="$t('family.payer')" class="mt-2" />
      </template>

      <template v-if="!income">
        <div class="mt-5 text-[13px] font-medium">{{ $t("operations.category") }}</div>
        <CategoryPicker
          v-model="category"
          class="mt-2"
          :categories="operations.categories"
          :label="$t('operations.category')"
        />
      </template>

      <Transition name="fade">
        <div
          v-if="duplicate && !check"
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

      <Transition name="fade">
        <div
          v-if="check && kept === null"
          class="mt-5 flex gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3"
          role="alert"
        >
          <Hourglass class="mt-0.5 size-4.5 shrink-0 text-warning" aria-hidden="true" />
          <div class="text-[12.5px]">
            <div class="font-semibold text-text">{{ $t("operations.impulseTitle") }}</div>
            <p class="mt-0.5 text-text-muted">
              {{
                $t("operations.impulseText", {
                  remaining: money(check.remainingToday),
                  over: money(check.over),
                  days: check.days,
                  newDaily: money(check.newDaily),
                  cut: money(check.dailyCut),
                })
              }}
            </p>
          </div>
        </div>
      </Transition>
      <Transition name="fade">
        <div
          v-if="kept !== null"
          class="mt-5 flex items-center gap-3 rounded-xl border border-success/30 bg-success-soft px-4 py-3"
          role="status"
        >
          <CircleCheck class="size-4.5 shrink-0 text-success" aria-hidden="true" />
          <p class="text-[12.5px] font-medium text-text">
            {{ $t("operations.impulseSkipped", { amount: money(kept) }) }}
          </p>
        </div>
      </Transition>

      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

      <div v-if="kept !== null" class="mt-6 flex justify-end">
        <button
          type="button"
          class="inline-flex h-9 items-center rounded-lg bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
          @click="operations.addOpen = false"
        >
          {{ $t("operations.close") }}
        </button>
      </div>
      <div v-else-if="check" class="mt-6 flex justify-end gap-2">
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
          @click="save(false, 'skip')"
        >
          {{ $t("operations.impulseSkip") }}
        </button>
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg border border-line px-4 text-[13px] font-medium text-text transition-colors hover:bg-surface-2 disabled:opacity-45"
          @click="save(false, 'wait')"
        >
          {{ $t("operations.impulseWait") }}
        </button>
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg bg-warning px-4 text-[13px] font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-45"
          @click="save(false, 'buy')"
        >
          {{ $t("operations.impulseBuy") }}
        </button>
      </div>

      <div v-else class="mt-6 flex justify-end gap-2">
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
          {{ income ? $t("operations.addIncome") : $t("operations.save") }}
        </button>
      </div>
    </form>
  </AppDialog>
</template>
