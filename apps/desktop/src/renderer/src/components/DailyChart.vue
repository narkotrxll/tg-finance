<script setup lang="ts">
import { computed, ref } from "vue";
import type { Language } from "@shared/domain";
import { formatCompact, formatMoney, formatShortDay, niceStep, parseDay } from "../lib/format";

/** Everyday spending per day as columns, with today's daily limit as a reference line. */
const props = defineProps<{
  days: { date: string; amount: number }[];
  limit: number | null;
  currency: string;
  language: Language;
}>();

const highest = computed(() => Math.max(props.limit ?? 0, ...props.days.map((d) => d.amount)));
const step = computed(() => niceStep(highest.value));
const top = computed(() => Math.max(step.value, Math.ceil(highest.value / step.value) * step.value));
/** From the top down to zero, one round step apart. */
const ticks = computed(() => Array.from({ length: top.value / step.value + 1 }, (_, i) => top.value - i * step.value));
const pct = (cents: number) => `${Math.min(100, (cents / top.value) * 100)}%`;
const over = (amount: number) => props.limit !== null && props.limit > 0 && amount > props.limit;
const money = (cents: number) => formatMoney(cents, props.currency, props.language);

/** About five date labels under the axis, always the first and the last day. */
const labelEvery = computed(() => Math.max(1, Math.ceil(props.days.length / 5)));
const showsLabel = (index: number) =>
  index === props.days.length - 1 ||
  (index % labelEvery.value === 0 && props.days.length - 1 - index >= labelEvery.value / 2);
const isWeekend = (day: string) => day.length === 10 && [0, 6].includes(parseDay(day).getDay());

const active = ref<number | null>(null);
const activeDay = computed(() => (active.value === null ? null : (props.days[active.value] ?? null)));
/** The tooltip follows the column, kept inside the chart at both ends. */
const tooltipLeft = computed(() => {
  if (active.value === null || props.days.length === 0) return "0%";
  const center = ((active.value + 0.5) / props.days.length) * 100;
  return `clamp(70px, ${center}%, calc(100% - 70px))`;
});
</script>

<template>
  <div class="relative">
    <div class="flex gap-3">
      <!-- Y axis: round amounts, no currency sign (the card title names what it counts) -->
      <div class="tabular relative h-[180px] w-9 shrink-0 text-right text-[11px] text-text-faint" aria-hidden="true">
        <span
          v-for="tick in ticks"
          :key="tick"
          class="absolute right-0 -translate-y-1/2"
          :style="{ top: `${100 - (tick / top) * 100}%` }"
        >
          {{ formatCompact(tick, language) }}
        </span>
      </div>

      <div class="relative min-w-0 flex-1">
        <!-- Hairline grid -->
        <div class="pointer-events-none absolute inset-x-0 top-0 h-[180px]" aria-hidden="true">
          <div
            v-for="tick in ticks"
            :key="tick"
            class="absolute inset-x-0 h-px"
            :class="tick === 0 ? 'bg-line-strong' : 'bg-line'"
            :style="{ top: `${100 - (tick / top) * 100}%` }"
          />
          <div v-if="limit" class="absolute inset-x-0 h-px bg-text-faint" :style="{ bottom: pct(limit) }">
            <span class="absolute -top-[18px] right-0 rounded bg-surface px-1 text-[11px] font-medium text-text-muted">
              {{ $t("analytics.limit", { amount: formatMoney(limit, currency, language, true) }) }}
            </span>
          </div>
        </div>

        <!-- Columns: the whole slot is the hover target; the bar is at most 24px wide -->
        <div class="relative flex h-[180px] items-end gap-[2px]" @mouseleave="active = null">
          <button
            v-for="(day, index) in days"
            :key="day.date"
            type="button"
            class="group flex h-full min-w-0 flex-1 cursor-default items-end justify-center rounded-md outline-none focus-visible:bg-surface-2"
            :aria-label="`${formatShortDay(day.date, language)}: ${money(day.amount)}`"
            @mouseenter="active = index"
            @focus="active = index"
            @blur="active = null"
          >
            <div
              v-if="day.amount > 0"
              class="column w-full max-w-6 rounded-t-[4px] transition-opacity duration-150"
              :class="[
                over(day.amount) ? 'bg-danger' : 'bg-accent',
                active !== null && active !== index ? 'opacity-60' : '',
              ]"
              :style="{ height: pct(day.amount), '--delay': `${index * 12}ms` }"
            />
          </button>
        </div>

        <!-- Dates -->
        <div class="mt-2 flex gap-[2px] text-[11px] text-text-faint" aria-hidden="true">
          <div v-for="(day, index) in days" :key="day.date" class="relative min-w-0 flex-1">
            <span
              v-if="showsLabel(index)"
              class="absolute left-1/2 -translate-x-1/2 whitespace-nowrap"
              :class="isWeekend(day.date) ? 'text-text-muted' : ''"
            >
              {{ formatShortDay(day.date, language) }}
            </span>
          </div>
        </div>
        <div class="h-4" />

        <!-- Tooltip -->
        <Transition name="fade">
          <div
            v-if="activeDay"
            class="pointer-events-none absolute top-0 z-10 w-[140px] -translate-x-1/2 rounded-lg border border-line bg-surface px-3 py-2 shadow-lg"
            :style="{ left: tooltipLeft }"
            role="status"
          >
            <div class="text-[11.5px] text-text-muted">{{ formatShortDay(activeDay.date, language) }}</div>
            <div class="tabular text-[13.5px] font-semibold">{{ money(activeDay.amount) }}</div>
            <div v-if="over(activeDay.amount) && limit" class="mt-0.5 text-[11.5px] font-medium text-danger">
              {{ $t("analytics.overLimit", { amount: money(activeDay.amount - limit) }) }}
            </div>
          </div>
        </Transition>
      </div>
    </div>

    <!-- The same numbers as a table, for screen readers -->
    <table class="sr-only">
      <caption>
        {{
          $t("analytics.byDay")
        }}
      </caption>
      <thead>
        <tr>
          <th scope="col">{{ $t("analytics.day") }}</th>
          <th scope="col">{{ $t("analytics.amount") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="day in days" :key="day.date">
          <td>{{ formatShortDay(day.date, language) }}</td>
          <td>{{ money(day.amount) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.column {
  transform-origin: bottom;
  animation: column-grow 700ms var(--ease-out-soft) both;
  animation-delay: var(--delay);
}
@keyframes column-grow {
  from {
    transform: scaleY(0);
  }
}
</style>
