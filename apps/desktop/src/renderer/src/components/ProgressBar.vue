<script setup lang="ts">
import { computed } from "vue";

/** A spending bar warns near and past the limit; a goal's bar only turns green when reached. */
const props = defineProps<{ value: number; max: number; goal?: boolean }>();
const ratio = computed(() => (props.max > 0 ? props.value / props.max : 0));
const width = computed(() => `${Math.min(100, Math.max(0, ratio.value * 100))}%`);
const tone = computed(() => {
  if (props.goal) return ratio.value >= 1 ? "bg-success" : "bg-accent";
  return ratio.value > 1 ? "bg-danger" : ratio.value >= 0.85 ? "bg-warning" : "bg-accent";
});
</script>

<template>
  <div class="h-1.5 overflow-hidden rounded-full bg-surface-3">
    <div class="bar h-full rounded-full" :class="tone" :style="{ width }" />
  </div>
</template>

<style scoped>
.bar {
  transition: width 800ms var(--ease-out-soft);
  animation: bar-grow 900ms var(--ease-out-soft) both;
}
@keyframes bar-grow {
  from {
    width: 0;
  }
}
</style>
