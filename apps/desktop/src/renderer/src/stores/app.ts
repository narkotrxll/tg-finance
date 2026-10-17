import { defineStore } from "pinia";
import { ref } from "vue";
import type { AppInfo } from "@shared/domain";
import { call } from "../api";

export const useAppStore = defineStore("app", () => {
  const info = ref<AppInfo | null>(null);

  async function load(): Promise<AppInfo | null> {
    info.value = await call("app:getInfo").catch(() => null);
    return info.value;
  }

  return { info, load };
});
