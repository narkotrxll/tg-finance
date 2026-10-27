<script setup lang="ts">
import { CircleCheck, Flag, PiggyBank, Plus, Receipt } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import type { Bill, Goal } from "@shared/domain";
import { errorCode } from "../api";
import BillDialog from "../components/BillDialog.vue";
import DebtsCard from "../components/DebtsCard.vue";
import GoalDialog from "../components/GoalDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import ProgressBar from "../components/ProgressBar.vue";
import { errorText } from "../i18n";
import { billVisual, TONE_CLASSES } from "../lib/categories";
import { formatDayMonth, formatMoney } from "../lib/format";
import { useBudgetStore } from "../stores/budget";
import { usePlansStore } from "../stores/plans";
import { useSettingsStore } from "../stores/settings";

const plans = usePlansStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
onMounted(() => void plans.refresh().catch(() => {}));

const p = computed(() => plans.plans);
const lang = computed(() => settings.language);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number, whole = false) => formatMoney(cents, currency.value, lang.value, whole);

const billTarget = ref<Bill | "new" | null>(null);
const goalTarget = ref<Goal | "new" | null>(null);
const rowError = ref<string | null>(null);

const due = computed(() => p.value?.bills.filter((b) => b.paidThisMonth === false) ?? []);
const settled = computed(() => p.value?.bills.filter((b) => b.paidThisMonth !== false) ?? []);
/** What is still to pay this month: the rest of a variable bill, the whole fixed one. */
const rest = (b: Bill) => (b.variable ? Math.max(0, b.amount - b.paidAmount) : b.amount);
const dueTotal = computed(() => due.value.reduce((sum, b) => sum + rest(b), 0));

// An open dialog follows the list (a change, a bank sync); a deleted item closes it.
watch(p, (value) => {
  if (billTarget.value && billTarget.value !== "new") {
    const id = billTarget.value.id;
    billTarget.value = value?.bills.find((b) => b.id === id) ?? null;
  }
  if (goalTarget.value && goalTarget.value !== "new") {
    const id = goalTarget.value.id;
    goalTarget.value = value?.goals.find((g) => g.id === id) ?? null;
  }
});

const paying = ref<number | null>(null);
async function markPaid(bill: Bill): Promise<void> {
  paying.value = bill.id;
  rowError.value = null;
  try {
    await plans.markBillPaid(bill.id);
  } catch (failure) {
    rowError.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    paying.value = null;
  }
}

function billSubtitle(b: Bill): string {
  if (b.paidThisMonth === null) return "plans.inCardBalance";
  if (b.paidThisMonth) return "plans.nextOn";
  if (b.variable && b.paidAmount > 0) return "plans.paidSoFar";
  return b.overdue ? "plans.overdue" : "plans.dueOn";
}

const buttonClass =
  "inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold transition-colors disabled:opacity-45";
</script>

<template>
  <div>
    <PageHeader :title="$t('nav.plans')">
      <template v-if="p">
        <button
          type="button"
          :class="[buttonClass, 'border border-line text-text hover:bg-surface-2']"
          @click="goalTarget = 'new'"
        >
          <Flag class="size-4" aria-hidden="true" />
          {{ $t("plans.newGoal") }}
        </button>
        <button
          type="button"
          :class="[buttonClass, 'bg-accent text-on-accent hover:bg-accent-hover']"
          @click="billTarget = 'new'"
        >
          <Plus class="size-4" aria-hidden="true" />
          {{ $t("plans.newBill") }}
        </button>
      </template>
    </PageHeader>

    <!-- Loading -->
    <div v-if="!plans.loaded" class="grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-4" aria-busy="true">
      <div class="skeleton h-[360px] rounded-2xl" />
      <div class="skeleton h-[240px] rounded-2xl" />
    </div>

    <!-- No budget yet -->
    <div
      v-else-if="!p"
      class="rise-in flex flex-col items-center rounded-2xl border border-line bg-surface px-8 py-14 text-center"
    >
      <div class="grid size-12 place-items-center rounded-2xl bg-surface-2 text-text-muted">
        <Flag class="size-5" aria-hidden="true" />
      </div>
      <p class="mt-4 max-w-[420px] text-[13.5px] text-text-muted">{{ $t("plans.noBudget") }}</p>
      <RouterLink
        to="/"
        class="mt-5 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
      >
        {{ $t("analytics.setUp") }}
      </RouterLink>
    </div>

    <div v-else class="grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] items-start gap-4">
      <!-- Monthly bills -->
      <section class="rise-in rounded-2xl border border-line bg-surface">
        <header class="flex items-baseline justify-between gap-3 px-5 pt-4 pb-1">
          <h2 class="text-[13.5px] font-semibold">{{ $t("plans.bills") }}</h2>
          <span v-if="due.length > 0" class="tabular text-[12.5px] text-text-muted">
            {{ $t("plans.dueTotal", { amount: money(dueTotal, true) }) }}
          </span>
        </header>
        <p class="px-5 text-[12px] text-text-faint">{{ $t("plans.billsHint") }}</p>

        <div v-if="p.bills.length === 0" class="px-5 pt-6 pb-7 text-center">
          <div class="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-2 text-text-muted">
            <Receipt class="size-5" aria-hidden="true" />
          </div>
          <p class="mx-auto mt-3 max-w-[380px] text-[13px] text-text-muted">{{ $t("plans.noBills") }}</p>
          <button
            type="button"
            :class="[buttonClass, 'mt-4 border border-line text-text hover:bg-surface-2']"
            @click="billTarget = 'new'"
          >
            <Plus class="size-4" aria-hidden="true" />
            {{ $t("plans.newBill") }}
          </button>
        </div>

        <template v-else>
          <p v-if="rowError" class="px-5 pt-2 text-[12.5px] text-danger" role="alert">{{ rowError }}</p>
          <div
            v-if="due.length > 0"
            class="px-5 pt-4 pb-1 text-[11.5px] font-medium tracking-wide text-text-faint uppercase"
          >
            {{ $t("plans.toPay") }}
          </div>
          <ul>
            <li
              v-for="b in due"
              :key="b.id"
              class="flex items-center gap-3 border-t border-line px-5 py-3 first:border-t-0"
            >
              <button type="button" class="flex min-w-0 flex-1 items-center gap-3 text-left" @click="billTarget = b">
                <div
                  class="grid size-9 shrink-0 place-items-center rounded-xl"
                  :class="TONE_CLASSES[billVisual(b.category).tone]"
                >
                  <component :is="billVisual(b.category).icon" class="size-4.5" aria-hidden="true" />
                </div>
                <div class="min-w-0 flex-1">
                  <div class="truncate text-[13.5px] font-medium">{{ b.name }}</div>
                  <div class="truncate text-[12px]" :class="b.overdue ? 'font-medium text-danger' : 'text-text-faint'">
                    {{
                      $t(billSubtitle(b), {
                        date: formatDayMonth(b.nextDate, lang),
                        paid: money(b.paidAmount, true),
                      })
                    }}
                  </div>
                </div>
                <div class="tabular shrink-0 text-[13.5px] font-semibold">
                  {{ b.variable ? $t("plans.about", { amount: money(b.amount, true) }) : money(b.amount, true) }}
                </div>
              </button>
              <button
                type="button"
                :disabled="paying === b.id"
                class="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 text-[12px] font-medium text-text-muted transition-colors hover:border-success/40 hover:bg-success-soft hover:text-success disabled:opacity-45"
                :aria-label="$t('plans.markPaidOf', { name: b.name })"
                @click="markPaid(b)"
              >
                <CircleCheck class="size-3.5" aria-hidden="true" />
                {{ $t("plans.paid") }}
              </button>
            </li>
          </ul>

          <template v-if="settled.length > 0">
            <div class="px-5 pt-4 pb-1 text-[11.5px] font-medium tracking-wide text-text-faint uppercase">
              {{ $t("plans.paidThisMonth") }}
            </div>
            <ul class="pb-1">
              <li v-for="b in settled" :key="b.id" class="border-t border-line first:border-t-0">
                <button
                  type="button"
                  class="flex w-full items-center gap-3 px-5 py-3 text-left"
                  @click="billTarget = b"
                >
                  <div
                    class="grid size-9 shrink-0 place-items-center rounded-xl"
                    :class="
                      b.paidThisMonth ? 'bg-success-soft text-success' : TONE_CLASSES[billVisual(b.category).tone]
                    "
                  >
                    <CircleCheck v-if="b.paidThisMonth" class="size-4.5" aria-hidden="true" />
                    <component :is="billVisual(b.category).icon" v-else class="size-4.5" aria-hidden="true" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-[13.5px] font-medium">{{ b.name }}</div>
                    <div class="truncate text-[12px] text-text-faint">
                      {{ $t(billSubtitle(b), { date: formatDayMonth(b.nextDate, lang) }) }}
                    </div>
                  </div>
                  <div class="tabular shrink-0 text-[13.5px] text-text-muted">
                    {{ money(b.variable && b.paidAmount > 0 ? b.paidAmount : b.amount, true) }}
                  </div>
                </button>
              </li>
            </ul>
          </template>
        </template>
      </section>

      <!-- Savings goals -->
      <section class="rise-in rounded-2xl border border-line bg-surface" style="--stagger: 1">
        <header class="px-5 pt-4 pb-1">
          <h2 class="text-[13.5px] font-semibold">{{ $t("plans.goals") }}</h2>
        </header>
        <div v-if="p.goals.length === 0" class="px-5 pt-5 pb-7 text-center">
          <div class="mx-auto grid size-11 place-items-center rounded-2xl bg-accent-soft text-accent-text">
            <Flag class="size-5" aria-hidden="true" />
          </div>
          <p class="mx-auto mt-3 max-w-[300px] text-[13px] text-text-muted">{{ $t("plans.noGoals") }}</p>
          <button
            type="button"
            :class="[buttonClass, 'mt-4 border border-line text-text hover:bg-surface-2']"
            @click="goalTarget = 'new'"
          >
            <Plus class="size-4" aria-hidden="true" />
            {{ $t("plans.newGoal") }}
          </button>
        </div>
        <ul v-else class="pt-1 pb-2">
          <li v-for="g in p.goals" :key="g.id">
            <button
              type="button"
              class="w-full px-5 py-3 text-left transition-colors hover:bg-surface-2/60"
              @click="goalTarget = g"
            >
              <div class="flex items-baseline justify-between gap-3">
                <span class="truncate text-[13.5px] font-medium">{{ g.name }}</span>
                <span class="tabular shrink-0 text-[12px] text-text-muted">
                  {{ g.target > 0 ? Math.floor((g.current / g.target) * 100) : 0 }}%
                </span>
              </div>
              <div class="mt-2"><ProgressBar :value="g.current" :max="g.target" goal /></div>
              <div class="mt-1.5 flex items-center justify-between gap-3 text-[12px] text-text-faint">
                <span class="tabular">{{ money(g.current, true) }} / {{ money(g.target, true) }}</span>
                <span v-if="g.jar" class="inline-flex min-w-0 items-center gap-1">
                  <PiggyBank class="size-3.5 shrink-0" aria-hidden="true" />
                  <span class="truncate">{{ g.jar }}</span>
                </span>
              </div>
            </button>
          </li>
        </ul>
      </section>

      <DebtsCard class="col-span-2" />
    </div>

    <BillDialog v-model="billTarget" />
    <GoalDialog v-model="goalTarget" :jars="p?.jars ?? []" />
  </div>
</template>
