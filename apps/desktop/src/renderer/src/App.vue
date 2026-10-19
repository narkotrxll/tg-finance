<script setup lang="ts">
import { TooltipProvider } from "reka-ui";
import { onBeforeUnmount, onMounted, watchEffect } from "vue";
import { useRouter } from "vue-router";
import AppSidebar from "./components/AppSidebar.vue";
import AppTitleBar from "./components/AppTitleBar.vue";
import MonobankConnectDialog from "./components/MonobankConnectDialog.vue";
import { useSettingsStore } from "./stores/settings";

const router = useRouter();
const settings = useSettingsStore();

// Theme: explicit choice, or follow the system.
const media = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => {
  const theme = settings.settings.theme;
  const dark = theme === "dark" || (theme === "system" && media.matches);
  document.documentElement.dataset["theme"] = dark ? "dark" : "light";
};
watchEffect(applyTheme);
media.addEventListener("change", applyTheme);

const pages = ["/", "/operations", "/analytics", "/plans"];
function onKeydown(event: KeyboardEvent): void {
  if (!event.ctrlKey || event.altKey || event.shiftKey) return;
  if (event.key === ",") {
    event.preventDefault();
    void router.push("/settings");
    return;
  }
  const page = pages[Number(event.key) - 1];
  if (page !== undefined) {
    event.preventDefault();
    void router.push(page);
  }
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  media.removeEventListener("change", applyTheme);
});
</script>

<template>
  <TooltipProvider>
    <div class="flex h-full flex-col">
      <AppTitleBar />
      <div class="flex min-h-0 flex-1">
        <AppSidebar />
        <main class="min-w-0 flex-1 overflow-y-auto">
          <div class="mx-auto max-w-[1080px] px-8 pt-7 pb-12">
            <RouterView v-slot="{ Component }">
              <Transition name="page" mode="out-in">
                <component :is="Component" />
              </Transition>
            </RouterView>
          </div>
        </main>
      </div>
    </div>
    <MonobankConnectDialog />
  </TooltipProvider>
</template>
