import { defineStore } from "pinia";
import { ref } from "vue";
import type { AppInfo, UpdateState } from "@shared/domain";
import { call } from "../api";

export const useAppStore = defineStore("app", () => {
  const info = ref<AppInfo | null>(null);
  /** The app's own updates; `update:changed` keeps it current. */
  const update = ref<UpdateState | null>(null);

  async function load(): Promise<AppInfo | null> {
    info.value = await call("app:getInfo").catch(() => null);
    update.value = await call("update:state").catch(() => null);
    return info.value;
  }

  async function checkForUpdate(): Promise<void> {
    update.value = await call("update:check");
  }

  return { info, update, load, checkForUpdate };
});
