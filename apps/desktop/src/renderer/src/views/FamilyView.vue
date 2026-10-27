<script setup lang="ts">
import { Gauge, Send, UserPlus, Users } from "@lucide/vue";
import { computed, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { FamilyMember } from "@shared/domain";
import { call, errorCode } from "../api";
import InviteDialog from "../components/InviteDialog.vue";
import MemberDialog from "../components/MemberDialog.vue";
import PageHeader from "../components/PageHeader.vue";
import ProgressBar from "../components/ProgressBar.vue";
import { errorText } from "../i18n";
import { TONE_CLASSES } from "../lib/categories";
import { memberLabel, memberTone } from "../lib/family";
import { formatDateRange, formatMoney } from "../lib/format";
import { useBudgetStore } from "../stores/budget";
import { useFamilyStore } from "../stores/family";
import { useSettingsStore } from "../stores/settings";

const { t } = useI18n();
const family = useFamilyStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
onMounted(() => void family.refresh().catch(() => {}));

const f = computed(() => family.family);
const lang = computed(() => settings.language);
const money = (cents: number) => formatMoney(cents, budget.summary?.currency ?? "UAH", lang.value, true);
const shared = computed(() => (f.value?.members.length ?? 0) > 1);

const target = ref<FamilyMember | "new" | null>(null);
const inviting = ref(false);
// An open dialog follows the list; a removed member closes it.
watch(f, (value) => {
  if (target.value && target.value !== "new") {
    const id = target.value.id;
    target.value = value?.members.find((m) => m.id === id) ?? null;
  }
});

function subtitle(m: FamilyMember): string {
  const parts: string[] = [];
  if (f.value?.botDatabase && !m.owner) parts.push(m.local ? t("family.noTelegram") : t("family.telegram"));
  if (m.cards.length > 0) parts.push(m.cards.join(", "));
  parts.push(m.count > 0 ? t("family.purchases", m.count) : t("family.noPurchases"));
  return parts.join(" · ");
}
const share = (m: FamilyMember) => (f.value && f.value.total > 0 ? Math.round((m.spent / f.value.total) * 100) : 0);

const connecting = ref(false);
const connectError = ref<string | null>(null);
async function connectBot(): Promise<void> {
  connecting.value = true;
  connectError.value = null;
  try {
    await call("setup:connectBotDatabase");
  } catch (failure) {
    connectError.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    connecting.value = false;
  }
}

const buttonClass =
  "inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-[13px] font-semibold transition-colors disabled:opacity-45";
</script>

<template>
  <div>
    <PageHeader
      :title="$t('nav.family')"
      :subtitle="f ? $t('family.subtitle', { range: formatDateRange(f.from, f.to, lang) }) : undefined"
    >
      <template v-if="f">
        <button
          v-if="f.botDatabase"
          type="button"
          :class="[buttonClass, 'border border-line text-text hover:bg-surface-2']"
          @click="inviting = true"
        >
          <Send class="size-4" aria-hidden="true" />
          {{ $t("family.invite") }}
        </button>
        <button
          type="button"
          :class="[buttonClass, 'bg-accent text-on-accent hover:bg-accent-hover']"
          @click="target = 'new'"
        >
          <UserPlus class="size-4" aria-hidden="true" />
          {{ $t("family.add") }}
        </button>
      </template>
    </PageHeader>

    <!-- Loading -->
    <div v-if="!family.loaded" class="grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-4" aria-busy="true">
      <div class="skeleton h-[300px] rounded-2xl" />
      <div class="skeleton h-[260px] rounded-2xl" />
    </div>

    <!-- No budget yet -->
    <div
      v-else-if="!f"
      class="rise-in flex flex-col items-center rounded-2xl border border-line bg-surface px-8 py-14 text-center"
    >
      <div class="grid size-12 place-items-center rounded-2xl bg-surface-2 text-text-muted">
        <Users class="size-5" aria-hidden="true" />
      </div>
      <p class="mt-4 max-w-[420px] text-[13.5px] text-text-muted">{{ $t("family.noBudget") }}</p>
      <RouterLink
        to="/"
        class="mt-5 inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
      >
        {{ $t("analytics.setUp") }}
      </RouterLink>
    </div>

    <div v-else class="grid grid-cols-[minmax(0,7fr)_minmax(0,5fr)] items-start gap-4">
      <!-- Members and what each spent -->
      <section class="rise-in rounded-2xl border border-line bg-surface">
        <header class="flex items-baseline justify-between gap-3 px-5 pt-4 pb-2">
          <h2 class="text-[13.5px] font-semibold">{{ $t("family.members") }}</h2>
          <span class="tabular text-[12.5px] text-text-muted">{{
            $t("family.total", { amount: money(f.total) })
          }}</span>
        </header>
        <ul class="pb-1">
          <li v-for="(m, index) in f.members" :key="m.id" class="border-t border-line">
            <button
              type="button"
              class="w-full px-5 py-3.5 text-left transition-colors hover:bg-surface-2/60"
              @click="target = m"
            >
              <div class="flex items-center gap-3">
                <div
                  class="grid size-9 shrink-0 place-items-center rounded-full text-[14px] font-semibold"
                  :class="TONE_CLASSES[memberTone(index)]"
                  aria-hidden="true"
                >
                  {{ memberLabel(m, t).slice(0, 1).toUpperCase() }}
                </div>
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="truncate text-[13.5px] font-medium">{{ memberLabel(m, t) }}</span>
                    <span
                      v-if="m.owner && shared"
                      class="shrink-0 rounded-full bg-surface-3 px-2 py-px text-[11px] font-medium text-text-muted"
                    >
                      {{ $t("family.ownerBadge") }}
                    </span>
                  </div>
                  <div class="truncate text-[12px] text-text-faint">{{ subtitle(m) }}</div>
                </div>
                <div class="shrink-0 text-right">
                  <div class="tabular text-[13.5px] font-semibold">{{ money(m.spent) }}</div>
                  <div class="tabular text-[11.5px] text-text-faint">
                    {{
                      m.limit ? $t("family.ofLimit", { limit: money(m.limit) }) : $t("family.share", { n: share(m) })
                    }}
                  </div>
                </div>
              </div>
              <div v-if="m.limit" class="mt-2.5 pl-12">
                <ProgressBar :value="m.spent" :max="m.limit" />
                <div
                  class="tabular mt-1 text-[11.5px]"
                  :class="m.spent > m.limit ? 'font-medium text-danger' : 'text-text-faint'"
                >
                  {{
                    m.spent > m.limit
                      ? $t("family.over", { amount: money(m.spent - m.limit) })
                      : $t("family.left", { amount: money(m.limit - m.spent) })
                  }}
                </div>
              </div>
            </button>
          </li>
        </ul>
      </section>

      <!-- How it works, and how to invite -->
      <section class="rise-in rounded-2xl border border-line bg-surface px-5 pt-4 pb-5" style="--stagger: 1">
        <h2 class="text-[13.5px] font-semibold">{{ $t("family.howTitle") }}</h2>
        <ul class="mt-3 space-y-3.5">
          <li class="flex gap-3">
            <div class="grid size-8 shrink-0 place-items-center rounded-xl bg-info-soft text-info">
              <Send class="size-4" aria-hidden="true" />
            </div>
            <p class="text-[12.5px] text-text-muted">{{ $t("family.howBot") }}</p>
          </li>
          <li class="flex gap-3">
            <div class="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
              <UserPlus class="size-4" aria-hidden="true" />
            </div>
            <p class="text-[12.5px] text-text-muted">{{ $t("family.howLocal") }}</p>
          </li>
          <li class="flex gap-3">
            <div class="grid size-8 shrink-0 place-items-center rounded-xl bg-success-soft text-success">
              <Gauge class="size-4" aria-hidden="true" />
            </div>
            <p class="text-[12.5px] text-text-muted">{{ $t("family.howLimit") }}</p>
          </li>
        </ul>
        <div v-if="!f.botDatabase" class="mt-5 border-t border-line pt-4">
          <p class="text-[12.5px] text-text-muted">{{ $t("family.needsBot") }}</p>
          <button
            type="button"
            :disabled="connecting"
            :class="[buttonClass, 'mt-3 w-full justify-center border border-line text-text hover:bg-surface-2']"
            @click="connectBot"
          >
            {{ $t("family.connectBot") }}
          </button>
          <p v-if="connectError" class="mt-2 text-[12.5px] text-danger" role="alert">{{ connectError }}</p>
        </div>
      </section>
    </div>

    <MemberDialog v-model="target" />
    <InviteDialog v-model:open="inviting" />
  </div>
</template>
