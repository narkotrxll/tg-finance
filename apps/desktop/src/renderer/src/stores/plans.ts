import { defineStore } from "pinia";
import { ref } from "vue";
import type {
  AddBillInput,
  AddGoalInput,
  DebtPlan,
  DebtStrategy,
  Plans,
  UpdateBillInput,
  UpdateGoalInput,
} from "@shared/domain";
import { call } from "../api";

export const usePlansStore = defineStore("plans", () => {
  const plans = ref<Plans | null>(null);
  /** False until the first answer. */
  const loaded = ref(false);
  const debts = ref<DebtPlan | null>(null);
  const strategy = ref<DebtStrategy>("snowball");
  let request = 0;

  async function refresh(): Promise<void> {
    const id = ++request;
    const [result, debtPlan] = await Promise.all([call("plans:get"), call("debts:plan", strategy.value)]);
    if (id !== request) return;
    plans.value = result;
    debts.value = debtPlan;
    loaded.value = true;
  }

  async function setStrategy(value: DebtStrategy): Promise<void> {
    strategy.value = value;
    await refresh();
  }

  // Every change is followed by "budget:changed", which refreshes the list (see main.ts).
  return {
    plans,
    loaded,
    debts,
    strategy,
    refresh,
    setStrategy,
    addBill: (input: AddBillInput) => call("plans:addBill", input),
    updateBill: (input: UpdateBillInput) => call("plans:updateBill", input),
    markBillPaid: (id: number) => call("plans:markBillPaid", id),
    deleteBill: (id: number) => call("plans:deleteBill", id),
    addGoal: (input: AddGoalInput) => call("plans:addGoal", input),
    updateGoal: (input: UpdateGoalInput) => call("plans:updateGoal", input),
    deleteGoal: (id: number) => call("plans:deleteGoal", id),
    setDebtBalance: (id: number, balanceCents: number) => call("debts:setBalance", { id, balanceCents }),
    findCredits: () => call("debts:find"),
    addCredits: (ids: string[]) => call("debts:add", ids),
  };
});
