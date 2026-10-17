<script setup lang="ts">
import { useId } from "vue";

withDefaults(defineProps<{ size?: number }>(), { size: 20 });

// Gradient ids must be unique when the mark appears twice on a page.
const id = useId();

/** Sesame seeds on the ring: angle in degrees around the centre. */
const seeds = [-150, -105, -62, -18, 34, 140];
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 32 32" aria-hidden="true">
    <defs>
      <linearGradient :id="`${id}-dough`" x1="6" y1="4" x2="26" y2="28" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#f9cd72" />
        <stop offset="0.55" stop-color="#eda33c" />
        <stop offset="1" stop-color="#c97516" />
      </linearGradient>
    </defs>
    <circle cx="16" cy="16" r="10" fill="none" :stroke="`url(#${id}-dough)`" stroke-width="7.5" />
    <!-- Glaze highlight along the upper left of the ring -->
    <path
      d="M8.2 11.4 A10 10 0 0 1 14.6 6.1"
      fill="none"
      stroke="#fff3d6"
      stroke-opacity="0.55"
      stroke-width="1.6"
      stroke-linecap="round"
    />
    <ellipse
      v-for="angle in seeds"
      :key="angle"
      :cx="16 + 10.4 * Math.cos((angle * Math.PI) / 180)"
      :cy="16 + 10.4 * Math.sin((angle * Math.PI) / 180)"
      rx="1.05"
      ry="0.55"
      fill="#fff7e6"
      :transform="`rotate(${angle + 90} ${16 + 10.4 * Math.cos((angle * Math.PI) / 180)} ${16 + 10.4 * Math.sin((angle * Math.PI) / 180)})`"
    />
  </svg>
</template>
