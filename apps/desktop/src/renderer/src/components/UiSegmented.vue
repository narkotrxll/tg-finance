<script setup lang="ts" generic="T extends string">
import { ToggleGroupItem, ToggleGroupRoot } from "reka-ui";

defineProps<{ options: { value: T; label: string }[]; label: string }>();
const model = defineModel<T>({ required: true });

function select(value: unknown): void {
  // A toggle group can be cleared by clicking the active item; a setting always has a value.
  if (typeof value === "string" && value !== "") model.value = value as T;
}
</script>

<template>
  <ToggleGroupRoot
    type="single"
    :model-value="model"
    :aria-label="label"
    class="inline-flex shrink-0 rounded-lg border border-line bg-surface-2 p-0.5"
    @update:model-value="select"
  >
    <ToggleGroupItem
      v-for="option in options"
      :key="option.value"
      :value="option.value"
      class="h-7.5 rounded-md px-3 text-[12.5px] font-medium whitespace-nowrap text-text-muted transition-colors duration-150 hover:text-text data-[state=on]:bg-surface data-[state=on]:text-text data-[state=on]:shadow-sm"
    >
      {{ option.label }}
    </ToggleGroupItem>
  </ToggleGroupRoot>
</template>
