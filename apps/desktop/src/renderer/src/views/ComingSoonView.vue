<script setup lang="ts">
import { ChartPie, Flag, ReceiptText, Sparkles } from "@lucide/vue";
import { computed } from "vue";
import PageHeader from "../components/PageHeader.vue";

const props = defineProps<{ page: "operations" | "analytics" | "plans" }>();
const icon = computed(() => ({ operations: ReceiptText, analytics: ChartPie, plans: Flag })[props.page]);
</script>

<template>
  <div>
    <PageHeader :title="$t(`nav.${page}`)" />
    <div
      class="rise-in flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface/60 px-8 py-16 text-center"
    >
      <div class="grid size-14 place-items-center rounded-2xl bg-accent-soft text-accent-text">
        <component :is="icon" class="size-6" aria-hidden="true" />
      </div>
      <span
        class="mt-5 inline-flex items-center gap-1 rounded-full bg-surface-3 px-2.5 py-0.5 text-[11.5px] font-medium text-text-muted"
      >
        <Sparkles class="size-3" aria-hidden="true" />
        {{ $t("soon.badge") }}
      </span>
      <p class="mt-3 max-w-[420px] text-[14px] text-text-muted">{{ $t(`soon.${page}`) }}</p>
    </div>
  </div>
</template>
