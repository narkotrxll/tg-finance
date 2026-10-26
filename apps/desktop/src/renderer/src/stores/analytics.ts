import { defineStore } from "pinia";
import { ref } from "vue";
import type { Analytics } from "@shared/domain";
import { call } from "../api";

export const useAnalyticsStore = defineStore("analytics", () => {
  const period = ref<Analytics["period"]>("current");
  const report = ref<Analytics | null>(null);
  /** False until the first answer for the chosen period. */
  const loaded = ref(false);
  let request = 0;

  async function refresh(): Promise<void> {
    const id = ++request;
    const result = await call("analytics:report", period.value);
    if (id !== request) return;
    report.value = result;
    loaded.value = true;
  }

  /** Another period: skeletons until it arrives, so the old numbers never pass for the new ones. */
  async function show(next: Analytics["period"]): Promise<void> {
    period.value = next;
    loaded.value = false;
    await refresh();
  }

  return { period, report, loaded, refresh, show };
});
