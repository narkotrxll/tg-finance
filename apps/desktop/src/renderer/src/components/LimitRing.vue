<script setup lang="ts">
import { computed } from "vue";

/**
 * The day's limit as a ring that fills as money is spent: gold while there is room,
 * amber close to the limit, red past it. The centre is a slot for the amounts.
 */
const props = withDefaults(defineProps<{ spent: number; limit: number; size?: number }>(), { size: 232 });

const stroke = 14;
const radius = computed(() => (props.size - stroke) / 2);
const circumference = computed(() => 2 * Math.PI * radius.value);
const ratio = computed(() => (props.limit > 0 ? props.spent / props.limit : props.spent > 0 ? 1 : 0));
const offset = computed(() => circumference.value * (1 - Math.min(1, Math.max(0, ratio.value))));
const tone = computed(() =>
  ratio.value > 1 ? "var(--app-danger)" : ratio.value >= 0.85 ? "var(--app-warning)" : "var(--app-accent)"
);
</script>

<template>
  <div class="relative grid place-items-center" :style="{ width: `${size}px`, height: `${size}px` }">
    <svg :width="size" :height="size" class="-rotate-90" aria-hidden="true">
      <circle
        :cx="size / 2"
        :cy="size / 2"
        :r="radius"
        fill="none"
        stroke="var(--app-surface-3)"
        :stroke-width="stroke"
      />
      <circle
        class="ring-progress"
        :cx="size / 2"
        :cy="size / 2"
        :r="radius"
        fill="none"
        :stroke="tone"
        :stroke-width="stroke"
        stroke-linecap="round"
        :stroke-dasharray="circumference"
        :stroke-dashoffset="offset"
        :style="{ '--ring-full': `${circumference}px` }"
      />
    </svg>
    <div class="absolute inset-0 grid place-items-center text-center"><slot /></div>
  </div>
</template>

<style scoped>
.ring-progress {
  transition:
    stroke-dashoffset 900ms var(--ease-out-soft),
    stroke 300ms ease;
  animation: ring-draw 1100ms var(--ease-out-soft) both;
}
/* On first paint the ring draws itself from empty. */
@keyframes ring-draw {
  from {
    stroke-dashoffset: var(--ring-full);
  }
}
</style>
