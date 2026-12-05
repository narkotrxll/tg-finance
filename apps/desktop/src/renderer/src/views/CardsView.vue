<script setup lang="ts">
import { Bot, CreditCard, PiggyBank, Plus, RefreshCw } from "@lucide/vue";
import { SwitchRoot, SwitchThumb } from "reka-ui";
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { BankAccount } from "@shared/domain";
import { errorCode } from "../api";
import PageHeader from "../components/PageHeader.vue";
import UiSegmented from "../components/UiSegmented.vue";
import { errorText } from "../i18n";
import { memberLabel } from "../lib/family";
import { formatAgo, formatMoney } from "../lib/format";
import { useAppStore } from "../stores/app";
import { useBankStore } from "../stores/bank";
import { useBudgetStore } from "../stores/budget";
import { useFamilyStore } from "../stores/family";
import { useSettingsStore } from "../stores/settings";

const { t } = useI18n();
const bank = useBankStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
const app = useAppStore();
const family = useFamilyStore();
onMounted(() => {
  void bank.refresh().catch(() => {});
  void budget.refresh();
});

const lang = computed(() => settings.language);
const totals = computed(() => budget.summary?.bank ?? null);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const money = (cents: number, code = currency.value) => formatMoney(cents, code, lang.value, true);

const cards = computed(() => bank.state.accounts.filter((a) => !a.isJar));
const jars = computed(() => bank.state.accounts.filter((a) => a.isJar));
// Demo data has no real bank behind it: nothing to link or ask Monobank for.
const canConnect = computed(() => !app.info?.demo);
const canSync = computed(() => canConnect.value && bank.state.accounts.length > 0 && !bank.state.syncedByBot);

/** What the card itself shows: own money plus the credit limit. */
const onCard = (account: BankAccount) => (account.balance === null ? null : account.balance + account.creditLimit);

// "Update now", counting toggles and removing, with a second click to confirm the removal.
const busy = ref(false);
const note = ref<{ text: string; error: boolean } | null>(null);
const confirmRemove = ref<number | null>(null);

async function act(action: () => Promise<string | null>): Promise<void> {
  busy.value = true;
  note.value = null;
  try {
    const text = await action();
    if (text) note.value = { text, error: false };
  } catch (failure) {
    note.value = {
      text: errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined),
      error: true,
    };
  } finally {
    busy.value = false;
  }
}

function syncNow(): void {
  void act(async () => {
    const result = await bank.syncNow();
    return result.waitSeconds === null
      ? t("bank.synced", { n: result.imported })
      : t("bank.syncWait", { seconds: result.waitSeconds });
  });
}

function setTracked(account: BankAccount, tracked: boolean): void {
  void act(async () => {
    await bank.setTracked(account.id, tracked);
    await budget.refresh();
    return null;
  });
}

function remove(account: BankAccount): void {
  if (confirmRemove.value !== account.id) {
    confirmRemove.value = account.id;
    return;
  }
  confirmRemove.value = null;
  void act(async () => {
    await bank.remove(account.id);
    return null;
  });
}

/** In a shared budget each card has an owner: its payments are that person's spending. */
const owners = computed(() => family.payers.map((m) => ({ value: m.id, label: memberLabel(m, t) })));

function setOwner(account: BankAccount, memberId: string): void {
  if (memberId === account.memberId) return;
  void act(async () => {
    const moved = await bank.setOwner(account.id, memberId);
    const member = family.payers.find((m) => m.id === memberId);
    return t("bank.ownerMoved", { card: account.name, name: member ? memberLabel(member, t) : "", n: moved });
  });
}

const removeClass = (account: BankAccount) =>
  confirmRemove.value === account.id
    ? "bg-danger-soft text-danger"
    : "text-text-faint hover:bg-surface-2 hover:text-text";
</script>

<template>
  <div>
    <PageHeader :title="$t('bank.title')" :subtitle="$t('bank.subtitle')">
      <button
        v-if="canSync"
        type="button"
        :disabled="busy"
        class="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
        @click="syncNow"
      >
        <RefreshCw class="size-4" :class="busy ? 'animate-spin' : ''" aria-hidden="true" />
        {{ $t("bank.syncNow") }}
      </button>
      <button
        v-if="canConnect"
        type="button"
        class="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
        :title="bank.state.accounts.length > 0 ? $t('bank.connectMore') : undefined"
        @click="bank.connectOpen = true"
      >
        <Plus class="size-4" aria-hidden="true" />
        {{ $t("bank.connect") }}
      </button>
    </PageHeader>

    <!-- What the counted cards add up to: the card balances, less the bank's money on them -->
    <section
      v-if="totals && cards.length > 0"
      class="rise-in grid grid-cols-3 divide-x divide-line rounded-2xl border border-line bg-surface text-center"
    >
      <div class="px-5 py-4">
        <div class="text-[12.5px] font-medium text-text-muted">{{ $t("bank.totalOwn") }}</div>
        <div
          class="selectable tabular mt-1 text-[24px] font-semibold tracking-[-0.02em]"
          :class="totals.onCards < 0 ? 'text-danger' : ''"
        >
          {{ money(totals.onCards) }}
        </div>
      </div>
      <div class="px-5 py-4">
        <div class="text-[12.5px] font-medium text-text-muted">{{ $t("bank.totalOnCards") }}</div>
        <div class="selectable tabular mt-1 text-[24px] font-semibold tracking-[-0.02em]">
          {{ money(totals.onCardsTotal) }}
        </div>
      </div>
      <div class="px-5 py-4">
        <div class="text-[12.5px] font-medium text-text-muted">{{ $t("bank.totalCredit") }}</div>
        <div class="selectable tabular mt-1 text-[24px] font-semibold tracking-[-0.02em] text-text-muted">
          {{ money(totals.creditLimit) }}
        </div>
      </div>
    </section>

    <p
      v-if="bank.state.sharedWithBot"
      class="rise-in mt-4 flex items-center gap-2.5 rounded-xl bg-surface-2 px-4 py-2.5 text-[12.5px] text-text-muted"
      style="--stagger: 1"
    >
      <Bot class="size-4 shrink-0 text-text-faint" aria-hidden="true" />
      {{ $t("bank.sharedWithBot") }}
      {{ bank.state.syncedByBot ? $t("bank.syncedByBot") : $t("bank.syncedByApp") }}
    </p>

    <p
      v-if="note"
      class="mt-4 rounded-xl px-4 py-2.5 text-[12.5px]"
      :class="note.error ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-text-muted'"
      role="status"
    >
      {{ note.text }}
    </p>

    <section
      v-if="bank.state.accounts.length === 0"
      class="rise-in mt-4 flex flex-col items-center rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center"
    >
      <div class="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">
        <CreditCard class="size-6" aria-hidden="true" />
      </div>
      <p class="mt-4 max-w-[420px] text-[13.5px] text-text-muted">{{ $t("bank.empty") }}</p>
    </section>

    <template v-else>
      <section
        v-if="cards.length > 0"
        class="rise-in mt-4 rounded-2xl border border-line bg-surface"
        style="--stagger: 2"
      >
        <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
          {{ $t("bank.cards") }}
        </h2>
        <ul>
          <li
            v-for="account in cards"
            :key="account.id"
            class="flex items-center gap-4 border-t border-line px-5 py-3.5"
          >
            <div
              class="grid size-10 shrink-0 place-items-center rounded-xl"
              :class="account.isTracked ? 'bg-accent-soft text-accent-text' : 'bg-surface-2 text-text-faint'"
            >
              <CreditCard class="size-5" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="truncate text-[14px] font-medium">{{ account.name }}</span>
                <span v-if="account.last4" class="tabular shrink-0 text-[12.5px] text-text-faint">
                  ••{{ account.last4 }}
                </span>
                <span
                  v-if="!account.isTracked"
                  class="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-faint"
                >
                  {{ $t("bank.notTracked") }}
                </span>
              </div>
              <div class="tabular mt-0.5 text-[12px] text-text-faint">
                <template v-if="account.creditLimit > 0 && onCard(account) !== null">
                  {{ $t("bank.onCard", { amount: money(onCard(account)!, account.currency) }) }} ·
                  {{ $t("bank.creditLimit", { amount: money(account.creditLimit, account.currency) }) }}
                </template>
                <template v-if="account.updatedAt">
                  <template v-if="account.creditLimit > 0"> · </template>
                  {{ $t("bank.updated", { time: formatAgo(account.updatedAt, lang) }) }}
                </template>
              </div>
              <div v-if="owners.length > 0 && account.memberId" class="mt-2 flex items-center gap-2">
                <span class="text-[12px] text-text-faint">{{ $t("bank.owner") }}</span>
                <UiSegmented
                  :model-value="account.memberId"
                  :options="owners"
                  :label="$t('bank.owner')"
                  @update:model-value="(value: string) => setOwner(account, value)"
                />
              </div>
            </div>
            <div class="w-[132px] shrink-0 text-right">
              <div
                class="selectable tabular text-[16px] font-semibold tracking-[-0.01em]"
                :class="[
                  account.balance !== null && account.balance < 0 ? 'text-danger' : '',
                  account.isTracked ? '' : 'text-text-muted',
                ]"
              >
                {{ account.balance === null ? "—" : money(account.balance, account.currency) }}
              </div>
              <div v-if="account.creditLimit > 0" class="text-[11.5px] text-text-faint">{{ $t("bank.own") }}</div>
            </div>
            <SwitchRoot
              :model-value="account.isTracked"
              :disabled="busy"
              :aria-label="$t('bank.tracked')"
              :title="$t('bank.trackedHint')"
              class="relative h-5.5 w-9.5 shrink-0 rounded-full bg-surface-3 transition-colors data-[state=checked]:bg-accent disabled:opacity-45"
              @update:model-value="(value: boolean) => setTracked(account, value)"
            >
              <SwitchThumb
                class="block size-4.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]"
              />
            </SwitchRoot>
            <button
              type="button"
              :disabled="busy"
              class="inline-flex h-8 w-[118px] shrink-0 items-center justify-center rounded-lg text-[12.5px] font-medium transition-colors disabled:opacity-45"
              :class="removeClass(account)"
              :title="confirmRemove === account.id ? $t('bank.removeConfirm', { name: account.name }) : undefined"
              @click="remove(account)"
              @blur="confirmRemove = confirmRemove === account.id ? null : confirmRemove"
            >
              {{ confirmRemove === account.id ? $t("bank.removeSure") : $t("bank.remove") }}
            </button>
          </li>
        </ul>
        <p class="border-t border-line px-5 py-3 text-[12px] text-text-faint">{{ $t("bank.trackedHint") }}</p>
      </section>

      <section
        v-if="jars.length > 0"
        class="rise-in mt-4 rounded-2xl border border-line bg-surface"
        style="--stagger: 3"
      >
        <h2 class="px-5 pt-4 pb-2 text-[12.5px] font-semibold tracking-wide text-text-faint uppercase">
          {{ $t("bank.jars") }}
        </h2>
        <ul>
          <li
            v-for="account in jars"
            :key="account.id"
            class="flex items-center gap-4 border-t border-line px-5 py-3.5"
          >
            <div class="grid size-10 shrink-0 place-items-center rounded-xl bg-success-soft text-success">
              <PiggyBank class="size-5" aria-hidden="true" />
            </div>
            <div class="min-w-0 flex-1">
              <div class="truncate text-[14px] font-medium">{{ account.name }}</div>
              <div v-if="account.updatedAt" class="text-[12px] text-text-faint">
                {{ $t("bank.updated", { time: formatAgo(account.updatedAt, lang) }) }}
              </div>
            </div>
            <div class="selectable tabular w-[132px] shrink-0 text-right text-[16px] font-semibold tracking-[-0.01em]">
              {{ account.balance === null ? "—" : money(account.balance, account.currency) }}
            </div>
            <button
              type="button"
              :disabled="busy"
              class="inline-flex h-8 w-[118px] shrink-0 items-center justify-center rounded-lg text-[12.5px] font-medium transition-colors disabled:opacity-45"
              :class="removeClass(account)"
              :title="confirmRemove === account.id ? $t('bank.removeConfirm', { name: account.name }) : undefined"
              @click="remove(account)"
              @blur="confirmRemove = confirmRemove === account.id ? null : confirmRemove"
            >
              {{ confirmRemove === account.id ? $t("bank.removeSure") : $t("bank.remove") }}
            </button>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
