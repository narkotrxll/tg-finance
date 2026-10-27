import { defineStore } from "pinia";
import { ref } from "vue";
import type { Analytics, AnalyticsRange, CategoryLimits, CategoryReport } from "@shared/domain";
import { call } from "../api";

const RANGE_KEY = "bublik.analytics.range";

/** The last chosen stretch, so Analytics opens where the person left it. */
function savedRange(): AnalyticsRange {
  try {
    const raw = localStorage.getItem(RANGE_KEY);
    if (raw) return JSON.parse(raw) as AnalyticsRange;
  } catch {}
  return "current";
}

export const useAnalyticsStore = defineStore("analytics", () => {
  const range = ref<AnalyticsRange>(savedRange());
  const report = ref<Analytics | null>(null);
  /** False until the first answer for the chosen stretch. */
  const loaded = ref(false);
  let request = 0;

  async function refresh(): Promise<void> {
    const id = ++request;
    let result: Analytics | null;
    try {
      result = await call("analytics:report", range.value);
    } catch (failure) {
      // A saved custom stretch that no longer makes sense falls back to the current period.
      if (range.value === "current") throw failure;
      range.value = "current";
      result = await call("analytics:report", range.value);
    }
    if (id !== request) return;
    report.value = result;
    loaded.value = true;
  }

  /** Another stretch: skeletons until it arrives, so the old numbers never pass for the new ones. */
  async function show(next: AnalyticsRange): Promise<void> {
    range.value = next;
    try {
      localStorage.setItem(RANGE_KEY, JSON.stringify(next));
    } catch {}
    loaded.value = false;
    await Promise.all([refresh(), refreshCategory()]);
  }

  /** One category up close, for the chosen stretch. */
  const category = ref<string | null>(null);
  const categoryReport = ref<CategoryReport | null>(null);
  let categoryRequest = 0;

  async function openCategory(key: string): Promise<void> {
    if (category.value !== key) categoryReport.value = null;
    category.value = key;
    await refreshCategory();
  }

  async function refreshCategory(): Promise<void> {
    const key = category.value;
    if (!key) return;
    const id = ++categoryRequest;
    const result = await call("analytics:category", { category: key, range: range.value });
    if (id === categoryRequest) categoryReport.value = result;
  }

  /** Limits on every category that can have one, with this period's spending. */
  const limits = ref<CategoryLimits>([]);
  const limitsLoaded = ref(false);
  async function refreshLimits(): Promise<void> {
    limits.value = await call("analytics:limits");
    limitsLoaded.value = true;
  }
  /** Each change is followed by "budget:changed", which refreshes what is on screen. */
  function setLimit(key: string, amountCents: number | null) {
    return call("analytics:setLimit", { category: key, amountCents });
  }

  return {
    range,
    report,
    loaded,
    refresh,
    show,
    category,
    categoryReport,
    openCategory,
    refreshCategory,
    limits,
    limitsLoaded,
    refreshLimits,
    setLimit,
  };
});
