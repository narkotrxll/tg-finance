import { defineStore } from "pinia";
import { computed, ref } from "vue";
import type { Family, FamilyMember, PartnerAlerts } from "@shared/domain";
import { call } from "../api";

export const useFamilyStore = defineStore("family", () => {
  const family = ref<Family | null>(null);
  /** False until the first answer. */
  const loaded = ref(false);
  let request = 0;

  async function refresh(): Promise<void> {
    const id = ++request;
    const result = await call("family:get");
    if (id !== request) return;
    family.value = result;
    loaded.value = true;
  }

  /** Who can be picked as the payer: only in a shared budget. */
  const payers = computed<FamilyMember[]>(() =>
    family.value && family.value.members.length > 1 ? family.value.members : []
  );

  // Every change is followed by "budget:changed", which refreshes the family (see main.ts).
  return {
    family,
    loaded,
    payers,
    refresh,
    addMember: (name: string) => call("family:addMember", name),
    rename: (id: string, name: string) => call("family:rename", { id, name }),
    setLimit: (id: string, amountCents: number | null) => call("family:setLimit", { id, amountCents }),
    setAlerts: (id: string, alerts: PartnerAlerts) => call("family:setAlerts", { id, alerts }),
    remove: (id: string) => call("family:remove", id),
    invite: () => call("family:invite"),
  };
});
