import { defineStore } from "pinia";
import { ref } from "vue";
import type { BankState } from "@shared/domain";
import { call } from "../api";

export const useBankStore = defineStore("bank", () => {
  const state = ref<BankState>({ accounts: [], sharedWithBot: false, syncedByBot: false });
  /** The Monobank dialog is one for the whole app; any screen can open it. */
  const connectOpen = ref(false);

  async function refresh(): Promise<void> {
    state.value = await call("bank:state");
  }

  /** Returns how many cards and jars were added. The token is not kept anywhere in the page. */
  async function connectMonobank(token: string, memberId?: string): Promise<number> {
    const { linked } = await call("bank:connectMonobank", { token, memberId });
    await refresh();
    return linked;
  }

  async function remove(id: number): Promise<void> {
    await call("bank:removeAccount", id);
    await refresh();
  }

  async function setTracked(id: number, tracked: boolean): Promise<void> {
    await call("bank:setTracked", { id, tracked });
    await refresh();
  }

  /** Moves a card and its operations to another household member; returns how many operations moved. */
  async function setOwner(id: number, memberId: string): Promise<number> {
    const { moved } = await call("bank:setOwner", { id, memberId });
    await refresh();
    return moved;
  }

  function syncNow() {
    return call("bank:syncNow");
  }

  return { state, connectOpen, refresh, connectMonobank, remove, setTracked, setOwner, syncNow };
});
