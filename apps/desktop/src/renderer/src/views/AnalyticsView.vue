<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChartPie,
  ChevronRight,
  Gauge,
  Gem,
  Receipt,
  Store,
  Users,
} from "@lucide/vue";
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { Analytics, AnalyticsRange } from "@shared/domain";
import CategoryLimitsDialog from "../components/CategoryLimitsDialog.vue";
import DailyChart from "../components/DailyChart.vue";
import PageHeader from "../components/PageHeader.vue";
import PeriodPicker from "../components/PeriodPicker.vue";
import StatCard from "../components/StatCard.vue";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import { formatDateRange, formatMoney } from "../lib/format";
import { useAnalyticsStore } from "../stores/analytics";
import { useBudgetStore } from "../stores/budget";
import { useSettingsStore } from "../stores/settings";

const { t } = useI18n();
const analytics = useAnalyticsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
onMounted(() => void analytics.refresh().catch(() => {}));

const r = computed(() => analytics.report);
const lang = computed(() => settings.language);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number, whole = false) => formatMoney(cents, currency.value, lang.value, whole);

const range = computed({
  get: () => analytics.range,
  set: (value: AnalyticsRange) => void analytics.show(value).catch(() => {}),
});
const limitsOpen = ref(false);

/** Whole percent change from the period before; null when there is nothing to compare with. */
function change(now: number, before: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}
// Names the stretch it is compared with, so "This month" and the same dates picked by hand read alike.
const beforeDates = computed(() =>
  r.value ? formatDateRange(r.value.before.from, r.value.before.to, lang.value) : ""
);
const totalChange = computed(() => (r.value ? change(r.value.total, r.value.previousTotal) : null));
/** Everyday spending per day of the period so far. */
const perDay = computed(() => {
  const days = r.value?.daily.length ?? 0;
  return days > 0 ? Math.round(r.value!.daily.reduce((sum, d) => sum + d.amount, 0) / days) : 0;
});
const maxCategory = computed(() => Math.max(1, ...(r.value?.categories.map((c) => c.amount) ?? [])));
/** A category with a limit fills its bar against the limit; the others against the biggest one. */
const barShare = (c: Analytics["categories"][number]) =>
  Math.min(1, c.limit ? c.amount / c.limit : c.amount / maxCategory.value);
const showsMembers = computed(() => (r.value?.members.length ?? 0) > 1);
const memberName = (m: Analytics["members"][number], index: number) =>
  m.name ?? (m.owner ? t("analytics.owner") : t("analytics.member", { n: index + 1 }));
</script>

<template>
  <div>
    <PageHeader
      :title="$t('nav.analytics')"
      :subtitle="r && analytics.loaded ? formatDateRange(r.from, r.to, lang) : undefined"
    >
      <button
        type="button"
        class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] font-medium text-text transition-colors hover:bg-surface-2"
        @click="limitsOpen = true"
      >
        <Gauge class="size-4 text-text-faint" aria-hidden="true" />
        {{ $t("analytics.limits") }}
      </button>
      <PeriodPicker v-model="range" :language="lang" />
    </PageHeader>

    <!-- Loading: the layout's shape -->
    <div v-if="!analytics.loaded" class="space-y-4" aria-busy="true">
      <div class="grid grid-cols-3 gap-4">
        <div v-for="n in 3" :key="n" class="skeleton h-[118px] rounded-2xl" />
      </div>
      <div class="skeleton h-[260px] rounded-2xl" />
      <div class="grid grid-cols-2 gap-4">
        <div class="skeleton h-[280px] rounded-2xl" />
        <div class="skeleton h-[280px] rounded-2xl" />
      </div>
    </div>

    <!-- No budget yet: the Today screen sets it up -->
    <div
      v-else-if="!r"
      class="rise-in flex flex-col items-center rounded-2xl border border-line bg-surface px-8 py-14 text-center"
    >
      <div class="grid size-12 place-items-center rounded-2xl bg-surface-2 text-text-muted">
        <ChartPie class="size-5" aria-hidden="true" />
      </div>
      <p class="mt-4 max-w-[420px] text-[13.5px] text-text-muted">{{ $t("analytics.noBudget") }}</p>
      <RouterLink
        to="/"
        class="mt-5 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
      >
        {{ $t("analytics.setUp") }}
      </RouterLink>
    </div>

    <template v-else>
      <div class="grid grid-cols-3 gap-4">
        <StatCard :label="$t('analytics.spent')" :icon="Receipt">
          <div class="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{{ money(r.total, true) }}</div>
          <div
            v-if="totalChange !== null"
            class="mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-medium"
            :class="totalChange < 0 ? 'text-success' : totalChange > 0 ? 'text-danger' : 'text-text-muted'"
          >
            <ArrowDown v-if="totalChange < 0" class="size-3.5" aria-hidden="true" />
            <ArrowUp v-else-if="totalChange > 0" class="size-3.5" aria-hidden="true" />
            {{
              totalChange < 0
                ? $t("analytics.less", { pct: -totalChange, dates: beforeDates })
                : totalChange > 0
                  ? $t("analytics.more", { pct: totalChange, dates: beforeDates })
                  : $t("analytics.same", { dates: beforeDates })
            }}
          </div>
          <div v-else class="mt-1.5 text-[12.5px] text-text-faint">{{ $t("analytics.nothingToCompare") }}</div>
        </StatCard>

        <StatCard :label="$t('analytics.perDay')" :icon="CalendarDays" :stagger="1">
          <div class="text-[26px] leading-tight font-semibold tracking-[-0.02em]">{{ money(perDay, true) }}</div>
          <div class="mt-1.5 text-[12.5px] text-text-faint">
            {{
              r.dailyLimit !== null
                ? $t("analytics.limitToday", { amount: money(r.dailyLimit, true) })
                : $t("analytics.everyday")
            }}
          </div>
        </StatCard>

        <StatCard :label="$t('analytics.saved')" :icon="Gem" :stagger="2">
          <div
            class="text-[26px] leading-tight font-semibold tracking-[-0.02em]"
            :class="r.savedByDeclining > 0 ? 'text-accent-text' : ''"
          >
            {{ money(r.savedByDeclining, true) }}
          </div>
          <div class="mt-1.5 text-[12.5px] text-text-faint">{{ $t("analytics.savedHint") }}</div>
        </StatCard>
      </div>

      <!-- Nothing spent in this period -->
      <div
        v-if="r.total === 0"
        class="rise-in mt-4 rounded-2xl border border-line bg-surface px-8 py-12 text-center text-[13.5px] text-text-muted"
      >
        {{ r.period === "current" ? $t("analytics.emptyCurrent") : $t("analytics.emptyRange") }}
      </div>

      <template v-else>
        <section class="rise-in mt-4 rounded-2xl border border-line bg-surface px-5 pt-4 pb-3" style="--stagger: 3">
          <h2 class="text-[13.5px] font-semibold">
            {{ r.step === "month" ? $t("analytics.byMonth") : $t("analytics.byDay") }}
          </h2>
          <p class="mt-0.5 mb-5 text-[12px] text-text-faint">{{ $t("analytics.byDayHint") }}</p>
          <DailyChart
            :days="r.daily"
            :limit="r.step === 'day' ? r.dailyLimit : null"
            :currency="currency"
            :language="lang"
          />
        </section>

        <div class="mt-4 grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] items-start gap-4">
          <!-- Categories, biggest first -->
          <section class="rise-in rounded-2xl border border-line bg-surface" style="--stagger: 4">
            <h2 class="px-5 pt-4 pb-2 text-[13.5px] font-semibold">{{ $t("analytics.byCategory") }}</h2>
            <ul class="pb-2">
              <li v-for="c in r.categories" :key="c.category">
                <RouterLink
                  :to="`/analytics/${c.category}`"
                  class="group flex items-center gap-3 px-5 py-2.5 transition-colors duration-150 hover:bg-surface-2/60"
                >
                  <div
                    class="grid size-8 shrink-0 place-items-center rounded-lg"
                    :class="TONE_CLASSES[categoryVisual(c.category).tone]"
                  >
                    <component :is="categoryVisual(c.category).icon" class="size-4" aria-hidden="true" />
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="flex items-baseline gap-2">
                      <span class="truncate text-[13px] font-medium">{{ c.title }}</span>
                      <span class="tabular shrink-0 text-[12px] text-text-faint">{{ c.share }}%</span>
                      <span class="flex-1" />
                      <span class="tabular shrink-0 text-[13px] font-semibold">{{ money(c.amount, true) }}</span>
                      <span v-if="c.limit" class="tabular shrink-0 text-[12px] text-text-faint">
                        {{ $t("analytics.ofLimit", { amount: money(c.limit, true) }) }}
                      </span>
                    </div>
                    <div class="mt-1.5 flex items-center gap-3">
                      <div class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
                        <div
                          class="category-bar h-full rounded-full"
                          :class="c.limit && c.amount > c.limit ? 'bg-danger' : 'bg-accent'"
                          :style="{ width: `${barShare(c) * 100}%` }"
                        />
                      </div>
                      <span
                        v-if="change(c.amount, c.previous) !== null"
                        class="tabular inline-flex w-14 shrink-0 items-center justify-end gap-0.5 text-[11.5px] font-medium"
                        :class="
                          change(c.amount, c.previous)! < 0
                            ? 'text-success'
                            : change(c.amount, c.previous)! > 0
                              ? 'text-danger'
                              : 'text-text-faint'
                        "
                        :title="$t('analytics.wasBefore', { amount: money(c.previous, true), dates: beforeDates })"
                      >
                        <ArrowDown v-if="change(c.amount, c.previous)! < 0" class="size-3" aria-hidden="true" />
                        <ArrowUp v-else-if="change(c.amount, c.previous)! > 0" class="size-3" aria-hidden="true" />
                        {{ Math.abs(change(c.amount, c.previous)!) }}%
                      </span>
                      <span v-else class="w-14 shrink-0 text-right text-[11.5px] text-text-faint">
                        {{ c.amount > 0 ? $t("analytics.new") : "" }}
                      </span>
                    </div>
                  </div>
                  <ChevronRight
                    class="size-4 shrink-0 text-text-faint opacity-0 transition-opacity group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </RouterLink>
              </li>
            </ul>
          </section>

          <div class="space-y-4">
            <!-- Where the money goes most often -->
            <section
              v-if="r.topMerchants.length > 0"
              class="rise-in rounded-2xl border border-line bg-surface"
              style="--stagger: 5"
            >
              <h2 class="flex items-center gap-2 px-5 pt-4 pb-2 text-[13.5px] font-semibold">
                <Store class="size-4 text-text-faint" aria-hidden="true" />
                {{ $t("analytics.topMerchants") }}
              </h2>
              <ol class="pb-2">
                <li v-for="(m, index) in r.topMerchants" :key="m.title" class="flex items-center gap-3 px-5 py-2">
                  <span class="tabular w-4 shrink-0 text-[12px] text-text-faint">{{ index + 1 }}</span>
                  <div class="min-w-0 flex-1">
                    <div class="truncate text-[13px] font-medium">{{ m.title }}</div>
                    <div class="text-[11.5px] text-text-faint">
                      {{ $t("analytics.times", { n: m.count }, m.count) }}
                    </div>
                  </div>
                  <span class="tabular shrink-0 text-[13px] font-semibold">{{ money(m.amount, true) }}</span>
                </li>
              </ol>
            </section>

            <!-- Who spent what, when the budget is shared -->
            <section v-if="showsMembers" class="rise-in rounded-2xl border border-line bg-surface" style="--stagger: 6">
              <h2 class="flex items-center gap-2 px-5 pt-4 pb-2 text-[13.5px] font-semibold">
                <Users class="size-4 text-text-faint" aria-hidden="true" />
                {{ $t("analytics.members") }}
              </h2>
              <ul class="pb-3">
                <li v-for="(m, index) in r.members" :key="m.id" class="px-5 py-2">
                  <div class="flex items-baseline justify-between gap-3">
                    <span class="truncate text-[13px] font-medium">{{ memberName(m, index) }}</span>
                    <span class="tabular shrink-0 text-[13px] font-semibold">{{ money(m.amount, true) }}</span>
                  </div>
                  <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div
                      class="category-bar h-full rounded-full bg-accent"
                      :style="{ width: `${r.total > 0 ? (m.amount / r.total) * 100 : 0}%` }"
                    />
                  </div>
                </li>
              </ul>
            </section>
          </div>
        </div>
      </template>
    </template>
    <CategoryLimitsDialog v-model:open="limitsOpen" />
  </div>
</template>

<style scoped>
.category-bar {
  transition: width 600ms var(--ease-out-soft);
  animation: bar-grow 800ms var(--ease-out-soft) both;
}
@keyframes bar-grow {
  from {
    width: 0;
  }
}
</style>
