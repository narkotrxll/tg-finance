<script setup lang="ts">
import { categoryVisual, TONE_CLASSES } from "../lib/categories";

defineProps<{ categories: { key: string; title: string }[]; label: string }>();
const model = defineModel<string>({ required: true });
</script>

<template>
  <div role="radiogroup" :aria-label="label" class="grid grid-cols-2 gap-1.5">
    <button
      v-for="category in categories"
      :key="category.key"
      type="button"
      role="radio"
      :aria-checked="model === category.key"
      class="flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[12.5px] transition-colors duration-150"
      :class="
        model === category.key
          ? 'border-accent bg-accent-soft font-medium text-text'
          : 'border-line text-text-muted hover:border-line-strong hover:text-text'
      "
      @click="model = category.key"
    >
      <span
        class="grid size-6 shrink-0 place-items-center rounded-md"
        :class="TONE_CLASSES[categoryVisual(category.key).tone]"
      >
        <component :is="categoryVisual(category.key).icon" class="size-3.5" aria-hidden="true" />
      </span>
      <span class="truncate">{{ category.title }}</span>
    </button>
  </div>
</template>
