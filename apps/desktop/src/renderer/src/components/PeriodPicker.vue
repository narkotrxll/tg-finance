<script setup lang="ts">
import { CalendarDays, Check, ChevronDown } from "@lucide/vue";
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from "reka-ui";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { ANALYTICS_PERIODS, type AnalyticsRange, type Language } from "@shared/domain";
import { formatDayRange, localDay } from "../lib/format";

/** A preset stretch or two days of the person's choice. */
const model = defineModel<AnalyticsRange>({ required: true });
const props = defineProps<{ language: Language }>();

const { t } = useI18n();
const open = ref(false);
const today = localDay(new Date());
const from = ref(today);
const to = ref(today);
watch(open, (isOpen) => {
  if (!isOpen) return;
  if (typeof model.value === "object") {
    from.value = model.value.from;
    to.value = model.value.to;
  }
});

const label = computed(() =>
  typeof model.value === "string"
    ? t(`analytics.periods.${model.value}`)
    : formatDayRange(model.value.from, model.value.to, props.language)
);
const customValid = computed(() => Boolean(from.value && to.value && from.value <= to.value && from.value <= today));

function pick(value: AnalyticsRange): void {
  model.value = value;
  open.value = false;
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger
      class="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] font-medium text-text transition-colors hover:bg-surface-2"
      :aria-label="$t('analytics.periodLabel')"
    >
      <CalendarDays class="size-4 text-text-faint" aria-hidden="true" />
      {{ label }}
      <ChevronDown class="size-3.5 text-text-faint" aria-hidden="true" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="end"
        :side-offset="6"
        class="popover-content z-50 w-[272px] rounded-xl border border-line bg-surface p-1.5 shadow-xl outline-none"
      >
        <ul role="listbox" :aria-label="$t('analytics.periodLabel')">
          <li v-for="preset in ANALYTICS_PERIODS" :key="preset">
            <button
              type="button"
              role="option"
              :aria-selected="model === preset"
              class="flex h-8.5 w-full items-center justify-between rounded-lg px-2.5 text-left text-[13px] transition-colors hover:bg-surface-2"
              :class="model === preset ? 'font-semibold text-text' : 'text-text-muted'"
              @click="pick(preset)"
            >
              {{ $t(`analytics.periods.${preset}`) }}
              <Check v-if="model === preset" class="size-4 text-accent-text" aria-hidden="true" />
            </button>
          </li>
        </ul>
        <form class="mt-1.5 border-t border-line px-2.5 pt-3 pb-2" @submit.prevent="pick({ from, to })">
          <div class="text-[12px] font-semibold text-text-faint">{{ $t("analytics.customRange") }}</div>
          <div class="mt-2 grid grid-cols-2 gap-2">
            <label class="text-[11.5px] text-text-faint">
              {{ $t("analytics.from") }}
              <input
                v-model="from"
                type="date"
                :max="today"
                class="mt-1 h-8.5 w-full rounded-lg border border-line bg-surface-2 px-2 text-[12.5px] text-text"
              />
            </label>
            <label class="text-[11.5px] text-text-faint">
              {{ $t("analytics.to") }}
              <input
                v-model="to"
                type="date"
                :min="from"
                :max="today"
                class="mt-1 h-8.5 w-full rounded-lg border border-line bg-surface-2 px-2 text-[12.5px] text-text"
              />
            </label>
          </div>
          <button
            type="submit"
            :disabled="!customValid"
            class="mt-3 inline-flex h-8.5 w-full items-center justify-center rounded-lg bg-accent text-[12.5px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
          >
            {{ $t("analytics.showRange") }}
          </button>
        </form>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
