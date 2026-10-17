<script setup lang="ts">
import type { Component } from "vue";

defineProps<{ label: string; icon: Component; stagger?: number }>();
</script>

<template>
  <section
    class="rise-in rounded-2xl border border-line bg-surface p-4 transition-colors duration-200 hover:border-line-strong"
    :style="{ '--stagger': stagger ?? 0 }"
  >
    <div class="flex items-center gap-2 text-[12.5px] font-medium text-text-muted">
      <component :is="icon" class="size-4 text-text-faint" aria-hidden="true" />
      {{ label }}
    </div>
    <div class="mt-2.5"><slot /></div>
  </section>
</template>
