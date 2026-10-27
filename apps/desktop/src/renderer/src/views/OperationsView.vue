<script setup lang="ts">
import { Plus, ReceiptText, Search, X } from "@lucide/vue";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { OPERATION_FILTERS, type Operation } from "@shared/domain";
import OperationDialog from "../components/OperationDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import UiSegmented from "../components/UiSegmented.vue";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import { memberLabel } from "../lib/family";
import { dayKey, formatDayHeading, formatMoney, formatTime } from "../lib/format";
import { useBudgetStore } from "../stores/budget";
import { useFamilyStore } from "../stores/family";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";

const SEARCH_DELAY_MS = 250;

const { t } = useI18n();
const operations = useOperationsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
const family = useFamilyStore();

const selected = ref<Operation | null>(null);
const search = ref(operations.query);
const searchInput = ref<HTMLInputElement | null>(null);
const sentinel = ref<HTMLElement | null>(null);

const lang = computed(() => settings.language);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number) => formatMoney(cents, currency.value, lang.value);
const filters = computed(() => OPERATION_FILTERS.map((value) => ({ value, label: t(`operations.filters.${value}`) })));
/** In a shared budget: everyone, or what one member paid. */
const ALL = "";
const payerFilters = computed(() => [
  { value: ALL, label: t("family.everyone") },
  ...family.payers.map((m) => ({ value: m.id, label: memberLabel(m, t) })),
]);
const payer = computed({
  get: () => operations.member ?? ALL,
  set: (value: string) => (operations.member = value === ALL ? null : value),
});

/** Operations by local day, newest first, with what the day counts as spending. */
const days = computed(() => {
  const groups: { key: string; date: string; spent: number; items: Operation[] }[] = [];
  for (const op of operations.items) {
    const key = dayKey(op.date);
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, date: op.date, spent: 0, items: [] };
      groups.push(group);
    }
    group.spent += op.spending;
    group.items.push(op);
  }
  return groups;
});

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch(search, (value) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    operations.query = value.trim();
    void operations.reset();
  }, SEARCH_DELAY_MS);
});
watch(
  () => [operations.filter, operations.member],
  () => void operations.reset()
);
// A member who left the family (or a budget of one again) is no longer a filter.
watch(
  () => family.payers,
  (payers) => {
    if (operations.member && !payers.some((m) => m.id === operations.member)) operations.member = null;
  }
);

// The next page loads by itself when the end of the list comes into view.
let observer: IntersectionObserver | null = null;
function onKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    searchInput.value?.focus();
  }
}
onMounted(() => {
  void operations.reset();
  observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) void operations.loadMore();
  });
  watch(
    sentinel,
    (element, previous) => {
      if (previous) observer?.unobserve(previous);
      if (element) observer?.observe(element);
    },
    { immediate: true }
  );
  window.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  clearTimeout(searchTimer);
  window.removeEventListener("keydown", onKeydown);
});

// Keep the open operation in step with the list (another change, a bank sync).
watch(
  () => operations.items,
  (items) => {
    if (selected.value) selected.value = items.find((op) => op.id === selected.value?.id) ?? selected.value;
  }
);
</script>

<template>
  <div>
    <PageHeader :title="$t('nav.operations')">
      <button
        type="button"
        class="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
        :disabled="!budget.summary"
        @click="operations.addOpen = true"
      >
        <Plus class="size-4" aria-hidden="true" />
        {{ $t("operations.add") }}
        <kbd class="ml-1 rounded bg-black/10 px-1.5 py-px text-[11px] font-medium">Ctrl N</kbd>
      </button>
    </PageHeader>

    <div class="rise-in mb-4 flex flex-wrap items-center gap-3">
      <label class="relative min-w-[220px] flex-1">
        <Search
          class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-faint"
          aria-hidden="true"
        />
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          :placeholder="$t('operations.search')"
          :aria-label="$t('operations.search')"
          class="h-9 w-full rounded-lg border border-line bg-surface pr-9 pl-9 text-[13px] transition-colors outline-none placeholder:text-text-faint focus:border-accent [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          v-if="search"
          type="button"
          class="absolute top-1/2 right-2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-text-faint hover:bg-surface-2 hover:text-text"
          :aria-label="$t('operations.close')"
          @click="search = ''"
        >
          <X class="size-3.5" aria-hidden="true" />
        </button>
      </label>
      <UiSegmented
        v-if="family.payers.length > 0"
        v-model="payer"
        :options="payerFilters"
        :label="$t('family.payer')"
      />
      <UiSegmented v-model="operations.filter" :options="filters" :label="$t('operations.filterLabel')" />
    </div>

    <!-- First load -->
    <div v-if="!operations.loaded" class="space-y-2" aria-busy="true">
      <div v-for="n in 6" :key="n" class="skeleton h-14 rounded-xl" />
    </div>

    <!-- Nothing yet, or nothing found -->
    <div
      v-else-if="operations.items.length === 0"
      class="rise-in flex flex-col items-center rounded-2xl border border-line bg-surface px-8 py-14 text-center"
    >
      <div class="grid size-12 place-items-center rounded-2xl bg-surface-2 text-text-muted">
        <ReceiptText class="size-5" aria-hidden="true" />
      </div>
      <p class="mt-4 max-w-[420px] text-[13.5px] text-text-muted">
        {{
          operations.query || operations.filter !== "all" || operations.member
            ? $t("operations.noResults")
            : $t("operations.empty")
        }}
      </p>
    </div>

    <template v-else>
      <section
        v-for="(day, dayIndex) in days"
        :key="day.key"
        class="rise-in mb-4 rounded-2xl border border-line bg-surface"
        :style="{ '--stagger': Math.min(dayIndex, 6) }"
      >
        <header class="flex items-baseline justify-between px-5 pt-3.5 pb-2">
          <h2 class="text-[13px] font-semibold first-letter:uppercase">{{ formatDayHeading(day.date, lang) }}</h2>
          <span v-if="day.spent > 0" class="tabular text-[12px] text-text-faint">
            {{ $t("operations.dayTotal", { amount: money(day.spent) }) }}
          </span>
        </header>
        <ul>
          <li v-for="op in day.items" :key="op.id">
            <button
              type="button"
              class="flex w-full items-center gap-3 border-t border-line px-5 py-3 text-left transition-colors duration-150 hover:bg-surface-2/60 focus-visible:bg-surface-2/60"
              @click="selected = op"
            >
              <div
                class="grid size-9 shrink-0 place-items-center rounded-xl"
                :class="TONE_CLASSES[categoryVisual(op.category).tone]"
              >
                <component :is="categoryVisual(op.category).icon" class="size-4.5" aria-hidden="true" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="truncate text-[13.5px] font-medium">{{ op.title }}</span>
                  <span
                    v-if="op.isHold"
                    class="shrink-0 rounded-full bg-warning-soft px-2 py-px text-[11px] font-medium text-warning"
                  >
                    {{ $t("operations.hold") }}
                  </span>
                </div>
                <div class="truncate text-[12px] text-text-faint">
                  <template v-if="op.member && !operations.member">{{ memberLabel(op.member, t) }} · </template>
                  {{ op.categoryTitle }} · {{ op.fromBank ? (op.card ?? "Monobank") : $t("operations.typed") }} ·
                  {{ formatTime(op.date, lang) }}
                </div>
              </div>
              <div
                class="tabular text-[13.5px] font-semibold"
                :class="op.direction === 'in' ? 'text-success' : op.spending === 0 ? 'text-text-muted' : 'text-text'"
              >
                {{ op.direction === "in" ? "+" : "−" }}{{ money(op.amount) }}
              </div>
            </button>
          </li>
        </ul>
      </section>

      <div ref="sentinel" class="h-px" />
      <div v-if="operations.hasMore" class="flex justify-center py-2">
        <button
          type="button"
          :disabled="operations.loading"
          class="inline-flex h-8 items-center rounded-lg border border-line px-4 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
          @click="operations.loadMore()"
        >
          {{ $t("operations.more") }}
        </button>
      </div>
    </template>

    <OperationDialog v-model="selected" />
  </div>
</template>
