import { defineStore } from "pinia";
import { ref } from "vue";
import type { BudgetSummary } from "@shared/domain";
import { call, errorCode } from "../api";

export const useBudgetStore = defineStore("budget", () => {
  const summary = ref<BudgetSummary | null>(null);
  /** False until the first answer, so the screen shows skeletons instead of the setup hint. */
  const loaded = ref(false);
  const error = ref<string | null>(null);

  async function refresh(): Promise<void> {
    try {
      summary.value = await call("budget:summary");
      error.value = null;
    } catch (failure) {
      error.value = errorCode(failure);
    } finally {
      loaded.value = true;
    }
  }

  return { summary, loaded, error, refresh };
});
