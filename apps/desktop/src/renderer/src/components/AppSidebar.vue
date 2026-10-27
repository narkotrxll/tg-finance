<script setup lang="ts">
import { ChartPie, CreditCard, Flag, ReceiptText, Settings, Sun, Users } from "@lucide/vue";

const items = [
  { to: "/", name: "today", icon: Sun, key: "1" },
  { to: "/operations", name: "operations", icon: ReceiptText, key: "2" },
  { to: "/analytics", name: "analytics", icon: ChartPie, key: "3" },
  { to: "/plans", name: "plans", icon: Flag, key: "4" },
  { to: "/cards", name: "cards", icon: CreditCard, key: "5" },
  { to: "/family", name: "family", icon: Users, key: "6" },
] as const;
</script>

<template>
  <nav class="flex w-[220px] shrink-0 flex-col border-r border-line bg-bg-subtle" :aria-label="$t('nav.main')">
    <ul class="flex flex-col gap-0.5 p-2.5 pt-3">
      <li v-for="item in items" :key="item.name">
        <RouterLink
          :to="item.to"
          class="group relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium text-text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-text"
          :active-class="item.to === '/' ? undefined : 'nav-active'"
          :exact-active-class="item.to === '/' ? 'nav-active' : undefined"
        >
          <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ $t(`nav.${item.name}`) }}</span>
          <kbd
            class="font-sans text-[11px] text-text-faint opacity-0 transition-opacity duration-150 group-hover:opacity-100"
            >Ctrl {{ item.key }}</kbd
          >
        </RouterLink>
      </li>
    </ul>

    <div class="mt-auto p-2.5">
      <RouterLink
        to="/settings"
        class="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium text-text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-text"
        active-class="nav-active"
      >
        <Settings class="size-4 shrink-0" aria-hidden="true" />
        {{ $t("nav.settings") }}
      </RouterLink>
    </div>
  </nav>
</template>

<style scoped>
.nav-active {
  background: var(--app-surface-3);
  color: var(--app-text);
}
/* A short gold mark slides in next to the current page. */
.nav-active::before {
  content: "";
  position: absolute;
  left: -10px;
  top: 50%;
  width: 3px;
  height: 16px;
  border-radius: 0 3px 3px 0;
  background: var(--app-accent);
  transform: translateY(-50%);
  animation: mark-in 220ms var(--ease-out-soft);
}
@keyframes mark-in {
  from {
    height: 0;
    opacity: 0;
  }
}
</style>
