<script setup lang="ts">
import {
  CalendarClock,
  CalendarRange,
  ChevronRight,
  CircleAlert,
  CreditCard,
  Flame,
  Gauge,
  Gem,
  Hourglass,
  PiggyBank,
  Plus,
  Wallet,
} from "@lucide/vue";
import { HoverCardContent, HoverCardPortal, HoverCardRoot, HoverCardTrigger } from "reka-ui";
import { computed, onMounted, onUnmounted, ref } from "vue";
import type { PendingPurchase } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import CategoryLimitsDialog from "../components/CategoryLimitsDialog.vue";
import LimitRing from "../components/LimitRing.vue";
import PageHeader from "../components/PageHeader.vue";
import ProgressBar from "../components/ProgressBar.vue";
import SetupWizard from "../components/SetupWizard.vue";
import StatCard from "../components/StatCard.vue";
import { useAnimatedNumber } from "../composables/useAnimatedNumber";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import { formatAgo, formatDayMonth, formatLongDate, formatMoney, formatOperationTime } from "../lib/format";
import { useAnalyticsStore } from "../stores/analytics";
import { useAppStore } from "../stores/app";
import { useBankStore } from "../stores/bank";
import { useBudgetStore } from "../stores/budget";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";

/** Bank data older than this gets a hint, as in the bot. */
const STALE_DATA_MS = 2 * 60 * 60 * 1000;

const budget = useBudgetStore();
const settings = useSettingsStore();
const bank = useBankStore();
const app = useAppStore();
const operations = useOperationsStore();
const analytics = useAnalyticsStore();
onMounted(() => {
  void budget.refresh();
  void analytics.refreshLimits().catch(() => {});
});
/** Categories with a limit, the closest to it first. */
const limited = computed(() =>
  analytics.limits.filter((l) => l.limit).sort((a, b) => b.spent / b.limit! - a.spent / a.limit!)
);
const limitsOpen = ref(false);

const s = computed(() => budget.summary);
const lang = computed(() => settings.language);
const money = (cents: number, whole = false) => formatMoney(cents, s.value?.currency ?? "UAH", lang.value, whole);

const remaining = computed(() => s.value?.today.remaining ?? 0);
const animatedRemaining = useAnimatedNumber(computed(() => Math.abs(remaining.value)));
const overspent = computed(() => remaining.value < 0);
/** Without linked cards the limit comes from the stated income; Monobank makes it follow the real balance. */
const offerMonobank = computed(() => !s.value?.bank && bank.state.accounts.length === 0 && !app.info?.demo);
// Purchases put off to think over: minutes left until it is time to decide.
const now = ref(Date.now());
const clock = setInterval(() => (now.value = Date.now()), 30_000);
onUnmounted(() => clearInterval(clock));
const minutesLeft = (p: PendingPurchase) => Math.ceil((new Date(p.decideAt).getTime() - now.value) / 60_000);
const deciding = ref<number | null>(null);
const pendingError = ref<string | null>(null);
async function decide(p: PendingPurchase, decision: "buy" | "skip"): Promise<void> {
  deciding.value = p.id;
  pendingError.value = null;
  try {
    await operations.decide(p.id, decision);
  } catch (failure) {
    pendingError.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    deciding.value = null;
  }
}

const staleSince = computed(() => {
  const updatedAt = s.value?.bank?.updatedAt;
  return updatedAt && Date.now() - new Date(updatedAt).getTime() >= STALE_DATA_MS ? updatedAt : null;
});
</script>

<template>
  <div>
    <PageHeader :title="$t('today.title')" :subtitle="formatLongDate(new Date(), lang)">
      <button
        v-if="s"
        type="button"
        class="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
        @click="operations.addOpen = true"
      >
        <Plus class="size-4" aria-hidden="true" />
        {{ $t("operations.add") }}
      </button>
    </PageHeader>

    <!-- First load: the layout's shape, so nothing jumps when the numbers arrive -->
    <div v-if="!budget.loaded" class="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-4" aria-busy="true">
      <div class="skeleton h-[340px] rounded-2xl" />
      <div class="grid grid-cols-2 gap-4">
        <div v-for="n in 4" :key="n" class="skeleton h-[124px] rounded-2xl" />
      </div>
    </div>

    <!-- No budget yet -->
    <SetupWizard v-else-if="!s" />

    <template v-else>
      <div
        v-if="s.period.shortfall > 0"
        class="rise-in mb-4 flex gap-3 rounded-2xl border border-danger/25 bg-danger-soft px-4 py-3.5"
        role="status"
      >
        <CircleAlert class="mt-0.5 size-4.5 shrink-0 text-danger" aria-hidden="true" />
        <div>
          <div class="text-[13.5px] font-semibold text-danger">
            {{ $t("today.shortfall", { amount: money(s.period.shortfall, true) }) }}
          </div>
          <p class="mt-0.5 text-[12.5px] text-text-muted">{{ $t("today.shortfallHint") }}</p>
        </div>
      </div>

      <div class="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-4">
        <!-- The day's limit -->
        <section class="rise-in flex flex-col items-center rounded-2xl border border-line bg-surface px-6 py-7">
          <LimitRing :spent="s.today.spent" :limit="s.today.limit" />
          <div class="mt-4 text-center">
            <div class="text-[12.5px] font-medium text-text-muted">
              {{ overspent ? $t("today.overspent") : $t("today.canSpend") }}
            </div>
            <div
              class="selectable tabular mt-1 text-[34px] leading-tight font-semibold tracking-[-0.03em]"
              :class="overspent ? 'text-danger' : 'text-text'"
            >
              {{ money(animatedRemaining, true) }}
            </div>
            <div class="mt-1 text-[12.5px] text-text-faint">
              {{ $t("today.ofLimit", { amount: money(s.today.limit, true) }) }}
            </div>
          </div>
          <div class="mt-5 flex flex-wrap items-center justify-center gap-2 text-[12.5px]">
            <span class="rounded-full bg-surface-2 px-2.5 py-1 text-text-muted">
              {{ $t("today.spent", { amount: money(s.today.spent) }) }}
            </span>
            <span
              v-if="s.streak > 0"
              class="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 font-medium text-accent-text"
            >
              <Flame class="size-3.5" aria-hidden="true" />
              {{ $t("today.streak", { n: s.streak }, s.streak) }}
            </span>
          </div>
        </section>

        <div class="grid grid-cols-2 gap-4">
          <StatCard :label="$t('today.payday')" :icon="CalendarClock" :stagger="1">
            <div class="tabular text-[22px] font-semibold tracking-[-0.02em]">
              {{ $t("today.days", { n: s.payday.days }, s.payday.days) }}
            </div>
            <div class="mt-1 text-[12.5px] text-text-faint">{{ formatDayMonth(s.payday.date, lang) }}</div>
          </StatCard>

          <StatCard :label="$t('today.week')" :icon="CalendarRange" :stagger="2">
            <div class="tabular text-[22px] font-semibold tracking-[-0.02em]">{{ money(s.week.spent, true) }}</div>
            <div class="mt-1 mb-2.5 text-[12.5px] text-text-faint">
              {{ $t("today.weekOf", { amount: money(s.week.limit, true) }) }}
            </div>
            <ProgressBar :value="s.week.spent" :max="s.week.limit" />
          </StatCard>

          <!-- Own money on the cards; pointing at it lists every account behind the number -->
          <HoverCardRoot v-if="s.bank" :open-delay="200" :close-delay="120">
            <HoverCardTrigger as-child>
              <StatCard :label="$t('today.onCards')" :icon="CreditCard" :stagger="3">
                <div
                  class="tabular text-[22px] font-semibold tracking-[-0.02em]"
                  :class="s.bank.onCards < 0 ? 'text-danger' : ''"
                >
                  {{ money(s.bank.onCards, true) }}
                </div>
                <RouterLink
                  to="/plans"
                  class="mt-1 inline-block text-[12.5px] text-text-faint underline-offset-2 transition-colors hover:text-text hover:underline"
                >
                  {{ $t("today.reserved", { amount: money(s.bank.reservedBills, true) }) }}
                </RouterLink>
              </StatCard>
            </HoverCardTrigger>
            <HoverCardPortal>
              <HoverCardContent
                side="left"
                align="start"
                :side-offset="10"
                :collision-padding="16"
                class="popover-content z-50 flex max-h-(--reka-hover-card-content-available-height) w-[320px] flex-col rounded-xl border border-line bg-surface p-1.5 text-center shadow-xl outline-none"
              >
                <div class="px-3 pt-2 pb-1.5 text-[11.5px] font-semibold tracking-wide text-text-faint uppercase">
                  {{ $t("bank.allAccounts") }}
                </div>
                <ul class="min-h-0 overflow-y-auto">
                  <li
                    v-for="account in bank.state.accounts"
                    :key="account.id"
                    class="border-t border-line px-3 py-2.5 first:border-t-0"
                    :class="account.isTracked && !account.isJar ? '' : 'opacity-60'"
                  >
                    <div class="flex items-center justify-center gap-1.5 text-[12.5px] text-text-muted">
                      <component :is="account.isJar ? PiggyBank : CreditCard" class="size-3.5" aria-hidden="true" />
                      <span class="truncate">{{ account.name }}</span>
                      <span v-if="account.last4" class="tabular text-text-faint">••{{ account.last4 }}</span>
                    </div>
                    <div
                      class="tabular mt-0.5 text-[15px] font-semibold"
                      :class="account.balance !== null && account.balance < 0 ? 'text-danger' : ''"
                    >
                      {{ account.balance === null ? "—" : formatMoney(account.balance, account.currency, lang, true) }}
                    </div>
                    <div
                      v-if="account.creditLimit > 0 && account.balance !== null"
                      class="tabular text-[11.5px] text-text-faint"
                    >
                      {{
                        $t("bank.onCard", {
                          amount: formatMoney(account.balance + account.creditLimit, account.currency, lang, true),
                        })
                      }}
                      ·
                      {{
                        $t("bank.creditLimit", {
                          amount: formatMoney(account.creditLimit, account.currency, lang, true),
                        })
                      }}
                    </div>
                    <div v-else-if="account.isJar || !account.isTracked" class="text-[11.5px] text-text-faint">
                      {{ account.isJar ? $t("bank.jar") : $t("bank.notTracked") }}
                    </div>
                  </li>
                </ul>
                <div
                  v-if="s.bank.creditLimit > 0"
                  class="tabular mx-1.5 mt-1 rounded-lg bg-surface-2 px-3 py-2.5 text-[12px] text-text-muted"
                >
                  <div>{{ $t("bank.totalOnCards") }}: {{ money(s.bank.onCardsTotal, true) }}</div>
                  <div>{{ $t("bank.totalCredit") }}: −{{ money(s.bank.creditLimit, true) }}</div>
                  <div class="mt-1 text-[13px] font-semibold text-text">
                    {{ $t("bank.totalOwn") }}: {{ money(s.bank.onCards, true) }}
                  </div>
                </div>
                <RouterLink
                  to="/cards"
                  class="mt-1.5 flex h-8 items-center justify-center rounded-lg text-[12.5px] font-medium text-accent-text transition-colors hover:bg-surface-2"
                >
                  {{ $t("bank.openCards") }}
                </RouterLink>
              </HoverCardContent>
            </HoverCardPortal>
          </HoverCardRoot>
          <StatCard v-else :label="$t('today.period')" :icon="Wallet" :stagger="3">
            <div
              class="tabular text-[22px] font-semibold tracking-[-0.02em]"
              :class="s.period.remaining < 0 ? 'text-danger' : ''"
            >
              {{ money(s.period.remaining, true) }}
            </div>
            <div class="mt-1 mb-2.5 text-[12.5px] text-text-faint">
              {{ $t("today.periodOf", { amount: money(s.period.free, true) }) }}
            </div>
            <ProgressBar :value="s.period.spent" :max="s.period.free" />
          </StatCard>

          <StatCard :label="$t('today.saved')" :icon="Gem" :stagger="4">
            <div class="tabular text-[22px] font-semibold tracking-[-0.02em] text-accent-text">
              {{ money(s.saved, true) }}
            </div>
            <div class="mt-1 text-[12.5px] text-text-faint">{{ $t("today.savedHint") }}</div>
          </StatCard>
        </div>
      </div>

      <button
        v-if="offerMonobank"
        type="button"
        class="rise-in group mt-4 flex w-full items-center gap-4 rounded-2xl border border-accent/30 bg-accent-soft px-5 py-4 text-left transition-colors hover:border-accent/60"
        style="--stagger: 5"
        @click="bank.connectOpen = true"
      >
        <div class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-on-accent">
          <CreditCard class="size-5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-[14px] font-semibold">{{ $t("bank.hintTitle") }}</div>
          <div class="mt-0.5 text-[12.5px] text-text-muted">{{ $t("bank.hintText") }}</div>
        </div>
        <ChevronRight
          class="size-4.5 shrink-0 text-accent-text transition-transform duration-150 group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </button>

      <!-- Limits by category, for the period between paydays -->
      <section
        v-if="limited.length > 0"
        class="rise-in mt-4 rounded-2xl border border-line bg-surface pb-2"
        style="--stagger: 5"
      >
        <div class="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 class="flex items-center gap-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
            <Gauge class="size-4" aria-hidden="true" />
            {{ $t("limits.title") }}
          </h2>
          <button
            type="button"
            class="text-[12.5px] font-medium text-text-muted transition-colors hover:text-text"
            @click="limitsOpen = true"
          >
            {{ $t("limits.edit") }}
          </button>
        </div>
        <ul class="grid grid-cols-2 gap-x-6 px-5">
          <li v-for="l in limited" :key="l.category">
            <RouterLink :to="`/analytics/${l.category}`" class="group block py-2">
              <div class="flex items-baseline gap-2 text-[13px]">
                <component
                  :is="categoryVisual(l.category).icon"
                  class="size-3.5 shrink-0 self-center text-text-faint"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1 truncate font-medium group-hover:underline">{{ l.title }}</span>
                <span
                  class="tabular shrink-0"
                  :class="l.spent > l.limit! ? 'font-semibold text-danger' : 'text-text-muted'"
                >
                  {{ money(l.spent, true) }} / {{ money(l.limit!, true) }}
                </span>
              </div>
              <ProgressBar class="mt-1.5" :value="l.spent" :max="l.limit!" />
            </RouterLink>
          </li>
        </ul>
      </section>
      <button
        v-else-if="analytics.limitsLoaded"
        type="button"
        class="rise-in mt-4 flex w-full items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-3.5 text-left text-[13px] text-text-muted transition-colors hover:border-line-strong hover:text-text"
        style="--stagger: 5"
        @click="limitsOpen = true"
      >
        <Gauge class="size-4 shrink-0" aria-hidden="true" />
        {{ $t("limits.offer") }}
      </button>

      <p v-if="staleSince" class="mt-3 text-[12.5px] text-warning">
        {{ $t("today.staleData", { time: formatAgo(staleSince, lang) }) }}
      </p>

      <!-- Purchases put off to think over -->
      <section
        v-if="s.pending.length > 0"
        class="rise-in mt-4 rounded-2xl border border-warning/30 bg-surface"
        style="--stagger: 5"
      >
        <div class="px-5 pt-4 pb-2">
          <h2 class="text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
            {{ $t("today.pendingTitle") }}
          </h2>
          <p class="mt-0.5 text-[12px] text-text-faint">{{ $t("today.pendingHint") }}</p>
        </div>
        <p v-if="pendingError" class="px-5 pb-2 text-[12.5px] text-danger" role="alert">{{ pendingError }}</p>
        <ul>
          <li v-for="p in s.pending" :key="p.id" class="flex items-center gap-3 border-t border-line px-5 py-3">
            <div class="grid size-9 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning">
              <Hourglass class="size-4.5" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="truncate text-[13.5px] font-medium">{{ p.title }}</div>
              <div class="truncate text-[12px] text-text-faint">
                {{ p.categoryTitle }} ·
                <span :class="minutesLeft(p) <= 0 ? 'font-medium text-warning' : ''">
                  {{ minutesLeft(p) > 0 ? $t("today.pendingIn", { n: minutesLeft(p) }) : $t("today.pendingNow") }}
                </span>
              </div>
            </div>
            <div class="tabular shrink-0 text-[13.5px] font-semibold">{{ money(p.amount, true) }}</div>
            <button
              type="button"
              :disabled="deciding === p.id"
              class="inline-flex h-8 shrink-0 items-center rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:border-success/40 hover:bg-success-soft hover:text-success disabled:opacity-45"
              @click="decide(p, 'skip')"
            >
              {{ $t("today.pendingSkip") }}
            </button>
            <button
              type="button"
              :disabled="deciding === p.id"
              class="inline-flex h-8 shrink-0 items-center rounded-lg border border-line px-3 text-[12.5px] font-medium text-text transition-colors hover:bg-surface-2 disabled:opacity-45"
              @click="decide(p, 'buy')"
            >
              {{ $t("today.pendingBuy") }}
            </button>
          </li>
        </ul>
      </section>

      <!-- Latest operations -->
      <section class="rise-in mt-4 rounded-2xl border border-line bg-surface" style="--stagger: 5">
        <div class="flex items-center justify-between px-5 pt-4 pb-2">
          <h2 class="text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">{{ $t("today.recent") }}</h2>
          <RouterLink
            to="/operations"
            class="inline-flex items-center gap-0.5 text-[12.5px] font-medium text-text-muted transition-colors hover:text-text"
          >
            {{ $t("today.allOperations") }}
            <ChevronRight class="size-3.5" aria-hidden="true" />
          </RouterLink>
        </div>
        <p v-if="s.recent.length === 0" class="border-t border-line px-5 py-6 text-[13px] text-text-muted">
          {{ $t("today.noRecent") }}
        </p>
        <ul v-else>
          <li
            v-for="(op, index) in s.recent"
            :key="op.id"
            class="rise-in flex items-center gap-3 border-t border-line px-5 py-3 transition-colors duration-150 hover:bg-surface-2/60"
            :style="{ '--stagger': 6 + index }"
          >
            <div
              class="grid size-9 shrink-0 place-items-center rounded-xl"
              :class="TONE_CLASSES[categoryVisual(op.category).tone]"
            >
              <component :is="categoryVisual(op.category).icon" class="size-4.5" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="selectable truncate text-[13.5px] font-medium">{{ op.title }}</div>
              <div class="truncate text-[12px] text-text-faint">
                {{ op.categoryTitle }} · {{ formatOperationTime(op.date, lang) }}
              </div>
            </div>
            <div
              class="selectable tabular text-[13.5px] font-semibold"
              :class="op.direction === 'in' ? 'text-success' : 'text-text'"
            >
              {{ op.direction === "in" ? "+" : "−" }}{{ money(op.amount) }}
            </div>
          </li>
        </ul>
      </section>
    </template>
    <CategoryLimitsDialog v-model:open="limitsOpen" />
  </div>
</template>
