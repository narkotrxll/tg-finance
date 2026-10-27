import { defineStore } from "pinia";
import { ref } from "vue";
import type { AddOperationInput, Operation, OperationPage, UpdateOperationInput } from "@shared/domain";
import { call } from "../api";

type Filter = "all" | "spending" | "income" | "other";
const PAGE = 40;

export const useOperationsStore = defineStore("operations", () => {
  const items = ref<Operation[]>([]);
  const categories = ref<OperationPage["categories"]>([]);
  const bills = ref<OperationPage["bills"]>([]);
  const hasMore = ref(false);
  const loaded = ref(false);
  const loading = ref(false);
  const filter = ref<Filter>("all");
  const query = ref("");
  /** Only what this household member paid; null for everyone. */
  const member = ref<string | null>(null);
  /** The add dialog is opened from the page header, the keyboard and the Today screen. */
  const addOpen = ref(false);
  /** Answers to an older request (the person typed on) are dropped. */
  let request = 0;

  /** Reloads what is on screen, keeping as many rows as were loaded. */
  async function refresh(): Promise<void> {
    const id = ++request;
    loading.value = true;
    try {
      const page = await call("operations:list", {
        offset: 0,
        limit: Math.min(100, Math.max(PAGE, items.value.length)),
        filter: filter.value,
        query: query.value,
        memberId: member.value,
      });
      if (id !== request) return;
      items.value = page.items;
      categories.value = page.categories;
      bills.value = page.bills;
      hasMore.value = page.hasMore;
      loaded.value = true;
    } finally {
      if (id === request) loading.value = false;
    }
  }

  async function reset(): Promise<void> {
    items.value = [];
    await refresh();
  }

  async function loadMore(): Promise<void> {
    if (!hasMore.value || loading.value) return;
    const id = ++request;
    loading.value = true;
    try {
      const page = await call("operations:list", {
        offset: items.value.length,
        limit: PAGE,
        filter: filter.value,
        query: query.value,
        memberId: member.value,
      });
      if (id !== request) return;
      items.value = [...items.value, ...page.items];
      hasMore.value = page.hasMore;
    } finally {
      if (id === request) loading.value = false;
    }
  }

  function add(input: AddOperationInput) {
    return call("operations:add", input);
  }

  /** Buy a purchase that was being thought over, or let it go. */
  function decide(id: number, decision: "buy" | "skip") {
    return call("operations:decide", { id, decision });
  }

  function update(input: UpdateOperationInput) {
    return call("operations:update", input);
  }

  function remove(id: number) {
    return call("operations:delete", id);
  }

  return {
    items,
    categories,
    bills,
    hasMore,
    loaded,
    loading,
    filter,
    query,
    member,
    addOpen,
    refresh,
    reset,
    loadMore,
    add,
    decide,
    update,
    remove,
  };
});
