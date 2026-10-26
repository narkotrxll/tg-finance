import { defineStore } from "pinia";
import { ref } from "vue";
import type { AddBillInput, AddGoalInput, Plans, UpdateBillInput, UpdateGoalInput } from "@shared/domain";
import { call } from "../api";

export const usePlansStore = defineStore("plans", () => {
  const plans = ref<Plans | null>(null);
  /** False until the first answer. */
  const loaded = ref(false);
  let request = 0;

  async function refresh(): Promise<void> {
    const id = ++request;
    const result = await call("plans:get");
    if (id !== request) return;
    plans.value = result;
    loaded.value = true;
  }

  // Every change is followed by "budget:changed", which refreshes the list (see main.ts).
  return {
    plans,
    loaded,
    refresh,
    addBill: (input: AddBillInput) => call("plans:addBill", input),
    updateBill: (input: UpdateBillInput) => call("plans:updateBill", input),
    markBillPaid: (id: number) => call("plans:markBillPaid", id),
    deleteBill: (id: number) => call("plans:deleteBill", id),
    addGoal: (input: AddGoalInput) => call("plans:addGoal", input),
    updateGoal: (input: UpdateGoalInput) => call("plans:updateGoal", input),
    deleteGoal: (id: number) => call("plans:deleteGoal", id),
  };
});
