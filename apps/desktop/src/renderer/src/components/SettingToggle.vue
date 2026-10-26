<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from "reka-ui";

/** One on/off row of the settings: a name, a line on what it does, and the switch. */
const model = defineModel<boolean>({ required: true });
defineProps<{ label: string; hint: string }>();
</script>

<template>
  <label class="flex cursor-pointer items-center justify-between gap-6 border-t border-line px-5 py-3.5">
    <span class="min-w-0">
      <span class="block text-[13.5px] font-medium">{{ label }}</span>
      <span class="mt-0.5 block text-[12px] text-text-faint">{{ hint }}</span>
    </span>
    <SwitchRoot
      v-model="model"
      :aria-label="label"
      class="relative h-5.5 w-9.5 shrink-0 rounded-full bg-surface-3 transition-colors data-[state=checked]:bg-accent"
    >
      <SwitchThumb
        class="block size-4.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]"
      />
    </SwitchRoot>
  </label>
</template>
