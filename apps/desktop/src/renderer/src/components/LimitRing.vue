<script setup lang="ts">
import { computed } from "vue";
import glazedUrl from "../assets/donut/donut-glazed.webp";
import plainUrl from "../assets/donut/donut-plain.webp";
import strawberryUrl from "../assets/donut/donut-strawberry.webp";

/**
 * The day's limit as a bublik: glaze pours round the plain dough clockwise from the top as
 * money is spent, and turns strawberry once the limit is passed. The hole shows the share spent.
 */
const FEATHER = 1.5;
const props = withDefaults(defineProps<{ spent: number; limit: number; size?: number }>(), { size: 216 });

const ratio = computed(() => (props.limit > 0 ? props.spent / props.limit : props.spent > 0 ? 1 : 0));
const filled = computed(() => Math.min(1, Math.max(0, ratio.value)));
const over = computed(() => ratio.value > 1);
/** The pour's end runs a little past 100%, so a full bublik has no soft seam at the top. */
const glaze = computed(() => `${filled.value * (100 + FEATHER)}%`);
const percent = computed(() => Math.round(Math.max(0, ratio.value) * 100));
</script>

<template>
  <div class="relative" :style="{ width: `${size}px`, height: `${size}px` }">
    <img :src="plainUrl" alt="" class="absolute inset-0 size-full select-none" draggable="false" />
    <img
      :src="glazedUrl"
      alt=""
      class="glaze absolute inset-0 size-full select-none"
      :style="{ '--glaze': glaze }"
      draggable="false"
    />
    <img
      :src="strawberryUrl"
      alt=""
      class="absolute inset-0 size-full transition-opacity duration-300 select-none"
      :class="over ? 'opacity-100' : 'opacity-0'"
      draggable="false"
    />
    <div
      class="tabular absolute inset-0 grid place-items-center text-[15px] font-semibold"
      :class="over ? 'text-danger' : 'text-text-muted'"
      aria-hidden="true"
    >
      {{ percent }}%
    </div>
  </div>
</template>

<style scoped>
@property --glaze {
  syntax: "<percentage>";
  inherits: false;
  initial-value: 0%;
}
.glaze {
  /* A slightly soft front edge, so the pour does not look cut with a knife. */
  mask-image: conic-gradient(#000 calc(var(--glaze) - 1.5%), transparent var(--glaze));
  transition: --glaze 900ms var(--ease-out-soft);
  animation: glaze-pour 1100ms var(--ease-out-soft) both;
}
/* On first paint the glaze pours from nothing. */
@keyframes glaze-pour {
  from {
    --glaze: 0%;
  }
}
</style>
