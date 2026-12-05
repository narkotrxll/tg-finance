<script setup lang="ts">
import { ArrowDown, ArrowLeft, ArrowUp, Gauge, PieChart, Receipt, Store, TrendingUp } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import type { AnalyticsRange, Operation } from "@shared/domain";
import { errorCode } from "../api";
import OperationDialog from "../components/OperationDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import PeriodPicker from "../components/PeriodPicker.vue";
import ProgressBar from "../components/ProgressBar.vue";
import StatCard from "../components/StatCard.vue";
import { errorText } from "../i18n";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import {
  currencySymbol,
  dayKey,
  formatDateRange,
  formatMoney,
  formatOperationTime,
  formatShortDay,
} from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useAnalyticsStore } from "../stores/analytics";
import { useBudgetStore } from "../stores/budget";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";

const route = useRoute();
const analytics = useAnalyticsStore();
const budget = useBudgetStore();
const operations = useOperationsStore();
const settings = useSettingsStore();

const key = computed(() => String(route.params.category ?? ""));
watch(key, (value) => value && void analytics.openCategory(value).catch(() => {}));
onMounted(() => {
  void analytics.openCategory(key.value).catch(() => {});
  // The operation dialog picks categories and bills from the operations list.
  if (!operations.loaded) void operations.refresh().catch(() => {});
});

const r = computed(() => (analytics.categoryReport?.category === key.value ? analytics.categoryReport : null));
const lang = computed(() => settings.language);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number, whole = false) => formatMoney(cents, currency.value, lang.value, whole);
const visual = computed(() => categoryVisual(key.value));

const range = computed({
  get: () => analytics.range,
  set: (value: AnalyticsRange) => void analytics.show(value).catch(() => {}),
});

// Names the stretch it is compared with, so "This month" and the same dates picked by hand read alike.
const beforeDates = computed(() =>
  r.value ? formatDateRange(r.value.before.from, r.value.before.to, lang.value) : ""
);
const change = computed(() => {
  if (!r.value || r.value.previous <= 0) return null;
  return Math.round(((r.value.amount - r.value.previous) / r.value.previous) * 100);
});
const highest = computed(() => Math.max(1, r.value?.limit ?? 0, ...(r.value?.history.map((h) => h.amount) ?? [])));
const historyLimit = computed(() => analytics.limits.find((l) => l.category === key.value)?.limit ?? r.value?.limit);
onMounted(() => void analytics.refreshLimits().catch(() => {}));

// Setting the limit right here
const editing = ref(false);
const draft = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
function startEditing(): void {
  draft.value = historyLimit.value ? String(Math.round(historyLimit.value / 100)) : "";
  error.value = null;
  editing.value = true;
}
async function saveLimit(amountCents: number | null): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await analytics.setLimit(key.value, amountCents);
    editing.value = false;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

const selected = ref<Operation | null>(null);
</script>

<template>
  <div>
    <RouterLink
      to="/analytics"
      class="mb-3 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-text-muted transition-colors hover:text-text"
    >
      <ArrowLeft class="size-3.5" aria-hidden="true" />
      {{ $t("nav.analytics") }}
    </RouterLink>
    <PageHeader :title="r?.title ?? ''" :subtitle="r ? formatDateRange(r.from, r.to, lang) : undefined">
      <PeriodPicker v-model="range" :language="lang" />
    </PageHeader>

    <div v-if="!r" class="space-y-4" aria-busy="true">
      <div class="grid grid-cols-3 gap-4">
        <div v-for="n in 3" :key="n" class="skeleton h-[118px] rounded-2xl" />
      </div>
      <div class="skeleton h-[220px] rounded-2xl" />
    </div>

    <template v-else>
      <div class="grid grid-cols-3 gap-4">
        <StatCard :label="$t('category.spent')" :icon="Receipt">
          <div class="flex items-center gap-3">
            <div class="grid size-9 shrink-0 place-items-center rounded-xl" :class="TONE_CLASSES[visual.tone]">
              <component :is="visual.icon" class="size-4.5" aria-hidden="true" />
            </div>
            <div class="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{{ money(r.amount, true) }}</div>
          </div>
          <div
            v-if="change !== null"
            class="mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-medium"
            :class="change < 0 ? 'text-success' : change > 0 ? 'text-danger' : 'text-text-muted'"
          >
            <ArrowDown v-if="change < 0" class="size-3.5" aria-hidden="true" />
            <ArrowUp v-else-if="change > 0" class="size-3.5" aria-hidden="true" />
            {{
              change < 0
                ? $t("analytics.less", { pct: -change, dates: beforeDates })
                : change > 0
                  ? $t("analytics.more", { pct: change, dates: beforeDates })
                  : $t("analytics.same", { dates: beforeDates })
            }}
          </div>
          <div v-else class="mt-1.5 text-[12.5px] text-text-faint">{{ $t("analytics.nothingToCompare") }}</div>
        </StatCard>

        <StatCard :label="$t('category.limit')" :icon="Gauge" :stagger="1">
          <form v-if="editing" class="flex items-center gap-2" @submit.prevent="saveLimit(parseAmountCents(draft))">
            <div class="relative min-w-0 flex-1">
              <input
                v-model="draft"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                :aria-label="$t('category.limit')"
                class="tabular h-9 w-full rounded-lg border border-line bg-bg-subtle pr-7 pl-3 text-[13.5px] font-semibold outline-none focus:border-accent"
              />
              <span
                class="pointer-events-none absolute inset-y-0 right-2.5 grid place-items-center text-[12px] text-text-faint"
              >
                {{ currencySymbol(currency, lang) }}
              </span>
            </div>
            <button
              type="submit"
              :disabled="busy || parseAmountCents(draft) === null"
              class="h-9 rounded-lg bg-accent px-3 text-[12.5px] font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-45"
            >
              {{ $t("limits.save") }}
            </button>
          </form>
          <template v-else-if="historyLimit">
            <div class="tabular text-[22px] font-semibold tracking-[-0.02em]">
              {{ $t("category.limitPerPeriod", { amount: money(historyLimit, true) }) }}
            </div>
            <template v-if="r.limit">
              <div
                class="mt-1 mb-2.5 text-[12.5px]"
                :class="r.amount > r.limit ? 'font-medium text-danger' : 'text-text-faint'"
              >
                {{
                  r.amount > r.limit
                    ? $t("category.over", { amount: money(r.amount - r.limit, true) })
                    : $t("category.left", { amount: money(r.limit - r.amount, true) })
                }}
              </div>
              <ProgressBar :value="r.amount" :max="r.limit" />
            </template>
            <div v-else class="mt-1 text-[12.5px] text-text-faint">{{ $t("category.limitOnlyCurrent") }}</div>
          </template>
          <div v-else class="text-[13px] text-text-muted">{{ $t("category.noLimit") }}</div>
          <div v-if="!editing && r.limitable" class="mt-2.5 flex gap-3 text-[12.5px] font-medium">
            <button type="button" class="text-accent-text hover:underline" @click="startEditing">
              {{ historyLimit ? $t("category.changeLimit") : $t("category.setLimit") }}
            </button>
            <button
              v-if="historyLimit"
              type="button"
              class="text-text-muted hover:text-text"
              :disabled="busy"
              @click="saveLimit(null)"
            >
              {{ $t("category.removeLimit") }}
            </button>
          </div>
          <p v-if="error" class="mt-2 text-[12px] text-danger" role="alert">{{ error }}</p>
        </StatCard>

        <StatCard v-if="r.projected !== null" :label="$t('category.pace')" :icon="TrendingUp" :stagger="2">
          <div
            class="tabular text-[26px] leading-tight font-semibold tracking-[-0.02em]"
            :class="r.limit && r.projected > r.limit ? 'text-danger' : ''"
          >
            {{ money(r.projected, true) }}
          </div>
          <div class="mt-1.5 text-[12.5px] text-text-faint">{{ $t("category.paceHint") }}</div>
        </StatCard>
        <StatCard v-else :label="$t('category.share')" :icon="PieChart" :stagger="2">
          <div class="tabular text-[26px] leading-tight font-semibold tracking-[-0.02em]">{{ r.share }}%</div>
          <div class="mt-1.5 text-[12.5px] text-text-faint">{{ $t("category.shareHint") }}</div>
        </StatCard>
      </div>

      <!-- The last periods between paydays -->
      <section class="rise-in mt-4 rounded-2xl border border-line bg-surface px-5 pt-4 pb-4" style="--stagger: 3">
        <h2 class="text-[13.5px] font-semibold">{{ $t("category.history") }}</h2>
        <p class="mt-0.5 mb-4 text-[12px] text-text-faint">{{ $t("category.historyHint") }}</p>
        <div class="relative flex h-[150px] items-end gap-3">
          <div
            v-if="historyLimit"
            class="pointer-events-none absolute inset-x-0 h-px bg-text-faint"
            :style="{ bottom: `${(historyLimit / highest) * 100}%` }"
            aria-hidden="true"
          />
          <div
            v-for="(h, index) in r.history"
            :key="h.from"
            class="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
          >
            <span class="tabular text-[11.5px] font-medium text-text-muted">{{ money(h.amount, true) }}</span>
            <div
              class="history-bar w-full max-w-14 rounded-t-md"
              :class="
                historyLimit && h.amount > historyLimit
                  ? index === r.history.length - 1
                    ? 'bg-danger'
                    : 'bg-danger/40'
                  : index === r.history.length - 1
                    ? 'bg-accent'
                    : 'bg-accent/40'
              "
              :style="{ height: `${Math.max(2, (h.amount / highest) * 100)}%`, '--delay': `${index * 40}ms` }"
            />
          </div>
        </div>
        <div class="mt-2 flex gap-3 text-[11.5px] text-text-faint">
          <span v-for="h in r.history" :key="h.from" class="min-w-0 flex-1 truncate text-center">
            {{ formatShortDay(dayKey(h.from), lang) }}
          </span>
        </div>
      </section>

      <div class="mt-4 grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start gap-4">
        <section class="rise-in rounded-2xl border border-line bg-surface" style="--stagger: 4">
          <h2 class="flex items-center gap-2 px-5 pt-4 pb-2 text-[13.5px] font-semibold">
            <Store class="size-4 text-text-faint" aria-hidden="true" />
            {{ $t("category.merchants") }}
          </h2>
          <p v-if="r.merchants.length === 0" class="px-5 pb-4 text-[13px] text-text-muted">
            {{ $t("category.empty") }}
          </p>
          <ol v-else class="pb-2">
            <li v-for="m in r.merchants" :key="m.title" class="px-5 py-2">
              <div class="flex items-baseline gap-3">
                <span class="min-w-0 flex-1 truncate text-[13px] font-medium">{{ m.title }}</span>
                <span class="tabular shrink-0 text-[13px] font-semibold">{{ money(m.amount, true) }}</span>
              </div>
              <div class="mt-1 flex items-center gap-3">
                <div class="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <div
                    class="h-full rounded-full bg-accent"
                    :style="{ width: `${r.amount > 0 ? Math.min(100, (m.amount / r.amount) * 100) : 0}%` }"
                  />
                </div>
                <span class="w-14 shrink-0 text-right text-[11.5px] text-text-faint">
                  {{ $t("analytics.times", { n: m.count }, m.count) }}
                </span>
              </div>
            </li>
          </ol>
        </section>

        <section class="rise-in rounded-2xl border border-line bg-surface" style="--stagger: 5">
          <h2 class="px-5 pt-4 pb-2 text-[13.5px] font-semibold">
            {{ $t("category.operations", { n: r.operations.length }, r.operations.length) }}
          </h2>
          <p v-if="r.operations.length === 0" class="px-5 pb-4 text-[13px] text-text-muted">
            {{ $t("category.empty") }}
          </p>
          <ul v-else class="pb-1">
            <li v-for="op in r.operations" :key="op.id">
              <button
                type="button"
                class="flex w-full items-center gap-3 border-t border-line px-5 py-2.5 text-left transition-colors duration-150 hover:bg-surface-2/60"
                @click="selected = op"
              >
                <div class="min-w-0 flex-1">
                  <div class="truncate text-[13px] font-medium">{{ op.title }}</div>
                  <div class="truncate text-[11.5px] text-text-faint">
                    {{ formatOperationTime(op.date, lang) }}<template v-if="op.card"> · {{ op.card }}</template>
                  </div>
                </div>
                <span
                  class="tabular shrink-0 text-[13px] font-semibold"
                  :class="op.kind === 'refund' ? 'text-success' : ''"
                >
                  {{ op.kind === "refund" ? "+" : "−" }}{{ money(op.amount) }}
                </span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </template>

    <OperationDialog v-model="selected" />
  </div>
</template>

<style scoped>
.history-bar {
  transition: height 600ms var(--ease-out-soft);
  animation: history-grow 700ms var(--ease-out-soft) both;
  animation-delay: var(--delay);
}
@keyframes history-grow {
  from {
    height: 0;
  }
}
</style>
