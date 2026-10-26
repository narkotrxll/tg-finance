<script setup lang="ts">
import { X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";

defineProps<{ title: string; description?: string; closeLabel: string; width?: number }>();
const open = defineModel<boolean>("open", { required: true });
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="dialog-overlay fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
      <DialogContent
        class="dialog-content fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-48px)] overflow-y-auto rounded-2xl border border-line bg-surface p-7 shadow-2xl outline-none"
        :style="{ width: `min(${width ?? 480}px, calc(100vw - 48px))` }"
      >
        <DialogClose
          class="absolute top-4 right-4 grid size-8 place-items-center rounded-lg text-text-faint transition-colors hover:bg-surface-2 hover:text-text"
          :aria-label="closeLabel"
        >
          <X class="size-4" aria-hidden="true" />
        </DialogClose>
        <DialogTitle class="pr-8 text-[17px] font-semibold tracking-[-0.01em]">{{ title }}</DialogTitle>
        <DialogDescription v-if="description" class="mt-1.5 text-[13px] text-text-muted">
          {{ description }}
        </DialogDescription>
        <DialogDescription v-else class="sr-only">{{ title }}</DialogDescription>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
