<script setup lang="ts">
import { FlaskConical } from "@lucide/vue";
import { useAppStore } from "../stores/app";
import LogoMark from "./LogoMark.vue";

const app = useAppStore();
const mac = navigator.userAgent.includes("Macintosh");
</script>

<template>
  <!-- Draggable title bar; the right side leaves room for the native caption buttons. -->
  <header
    class="drag-region flex h-10 shrink-0 items-center gap-2.5 border-b border-line bg-bg"
    :class="mac ? 'pl-20' : 'pl-4'"
    style="padding-right: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 12px)"
  >
    <LogoMark :size="18" />
    <span class="text-[13px] font-semibold tracking-[-0.01em] text-text">{{ $t("app.name") }}</span>
    <span
      v-if="app.info?.demo"
      class="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-text"
    >
      <FlaskConical class="size-3" aria-hidden="true" />
      {{ $t("app.demo") }}
    </span>
  </header>
</template>
