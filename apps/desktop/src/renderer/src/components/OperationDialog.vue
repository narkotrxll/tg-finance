<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from "reka-ui";
import { Check, CreditCard, PenLine, Pin, User } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { SETTABLE_OPERATION_KINDS, type Operation } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { categoryVisual, TONE_CLASSES } from "../lib/categories";
import { memberLabel } from "../lib/family";
import { formatDayHeading, formatMoney, formatTime } from "../lib/format";
import { useBudgetStore } from "../stores/budget";
import { useFamilyStore } from "../stores/family";
import { useOperationsStore } from "../stores/operations";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import CategoryPicker from "./CategoryPicker.vue";
import UiSegmented from "./UiSegmented.vue";

type Kind = (typeof SETTABLE_OPERATION_KINDS)[number];

/** The operation being looked at; null closes the dialog. */
const selected = defineModel<Operation | null>({ required: true });

const { t } = useI18n();
const operations = useOperationsStore();
const budget = useBudgetStore();
const settings = useSettingsStore();
const family = useFamilyStore();

const busy = ref(false);
const error = ref<string | null>(null);
const note = ref<string | null>(null);
const confirmDelete = ref(false);

const open = computed({
  get: () => selected.value !== null,
  set: (value: boolean) => {
    if (!value) selected.value = null;
  },
});
watch(
  () => selected.value?.id,
  () => {
    error.value = null;
    note.value = null;
    confirmDelete.value = false;
  }
);

const op = computed(() => selected.value);
const currency = computed(() => budget.summary?.currency ?? "UAH");
const kinds = computed(() =>
  SETTABLE_OPERATION_KINDS.map((value) => ({ value, label: t(`operations.kinds.${value}`) }))
);
/** A refund is an expense going the other way; a cash withdrawal is shown as is. */
const kind = computed<Kind | null>(() => {
  const value = op.value?.kind;
  if (value === "refund") return "expense";
  return value === "expense" || value === "income" || value === "transfer" || value === "savings" ? value : null;
});
const showsCategory = computed(() => op.value?.kind === "expense" || op.value?.kind === "refund");
/** A card payment can cover a monthly bill: then the daily limit does not count it. */
const linkedBill = computed(() => operations.bills.find((b) => b.id === op.value?.billId) ?? null);
const offersBills = computed(
  () => op.value?.fromBank === true && op.value.kind === "expense" && operations.bills.length > 0
);

/** Money coming in to a card can be a salary; the budget then learns when and how much it comes. */
const offersSalary = computed(() => op.value?.fromBank === true && op.value.direction === "in");

async function change(patch: {
  category?: string;
  kind?: Kind;
  billId?: number | null;
  isSalary?: boolean;
  memberId?: string;
}): Promise<void> {
  const current = op.value;
  if (!current || busy.value) return;
  busy.value = true;
  error.value = null;
  note.value = null;
  try {
    const result = await operations.update({ id: current.id, ...patch });
    selected.value = result.operation;
    if (patch.billId !== undefined) {
      const bill = operations.bills.find((b) => b.id === patch.billId);
      note.value = result.link
        ? [
            t(result.link.becameVariable ? "operations.linkedVariable" : "operations.linked", {
              name: bill?.name ?? "",
            }),
            result.link.alsoLinked > 0
              ? t("operations.linkedHistory", { n: result.link.alsoLinked }, result.link.alsoLinked)
              : "",
          ]
            .filter(Boolean)
            .join(" ")
        : t("operations.unlinked");
    } else if (patch.isSalary !== undefined) {
      note.value = patch.isSalary
        ? t("operations.salaryMarked", { n: result.affected }, result.affected)
        : t("operations.salaryUnmarked");
    } else if (patch.memberId !== undefined) {
      note.value = null;
    } else if (current.fromBank) {
      note.value =
        result.affected > 1
          ? t("operations.alsoChanged", { n: result.affected - 1 }, result.affected - 1)
          : t("operations.remembered");
    }
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

const category = computed({
  get: () => op.value?.category ?? "general",
  set: (value: string) => void change({ category: value }),
});
/** Who paid, in a shared budget: a partner may pay with the owner's card through shared access. */
const payers = computed(() => family.payers.map((m) => ({ value: m.id, label: memberLabel(m, t) })));
const payer = computed({
  get: () => op.value?.member?.id ?? "",
  set: (value: string) => void change({ memberId: value }),
});

const kindModel = computed({
  get: () => kind.value ?? "expense",
  set: (value: Kind) => void change({ kind: value }),
});

async function remove(): Promise<void> {
  const current = op.value;
  if (!current) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  busy.value = true;
  try {
    await operations.remove(current.id);
    selected.value = null;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
    confirmDelete.value = false;
  }
}
</script>

<template>
  <AppDialog v-model:open="open" :title="op?.title ?? ''" :close-label="$t('operations.close')" :width="520">
    <template v-if="op">
      <div class="mt-4 flex items-center gap-4">
        <div
          class="grid size-12 shrink-0 place-items-center rounded-2xl"
          :class="TONE_CLASSES[categoryVisual(op.category).tone]"
        >
          <component :is="categoryVisual(op.category).icon" class="size-5.5" aria-hidden="true" />
        </div>
        <div class="min-w-0 flex-1">
          <div
            class="selectable tabular text-[26px] leading-tight font-semibold tracking-[-0.02em]"
            :class="op.direction === 'in' ? 'text-success' : ''"
          >
            {{ op.direction === "in" ? "+" : "−" }}{{ formatMoney(op.amount, currency, settings.language) }}
          </div>
          <div class="mt-0.5 text-[12.5px] text-text-muted">
            {{ formatDayHeading(op.date, settings.language) }}, {{ formatTime(op.date, settings.language) }}
          </div>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap gap-2 text-[12px]">
        <span class="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-text-muted">
          <component :is="op.fromBank ? CreditCard : PenLine" class="size-3.5" aria-hidden="true" />
          {{ op.fromBank ? $t("operations.fromCard", { card: op.card ?? "Monobank" }) : $t("operations.typed") }}
        </span>
        <span
          v-if="op.member && payers.length === 0"
          class="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-text-muted"
          :title="$t('family.payer')"
        >
          <User class="size-3.5" aria-hidden="true" />
          {{ memberLabel(op.member, t) }}
        </span>
        <span v-if="op.isHold" class="rounded-full bg-warning-soft px-2.5 py-1 font-medium text-warning">
          {{ $t("operations.hold") }}
        </span>
      </div>

      <template v-if="payers.length > 0 && op.member">
        <div class="mt-6 text-[13px] font-medium">{{ $t("family.payer") }}</div>
        <UiSegmented v-model="payer" class="mt-2" :options="payers" :label="$t('family.payer')" />
      </template>

      <template v-if="op.fromBank && kind">
        <div class="mt-6 text-[13px] font-medium">{{ $t("operations.kind") }}</div>
        <UiSegmented v-model="kindModel" class="mt-2" :options="kinds" :label="$t('operations.kind')" />
      </template>

      <template v-if="showsCategory">
        <div class="mt-5 text-[13px] font-medium">{{ $t("operations.category") }}</div>
        <CategoryPicker
          v-model="category"
          class="mt-2"
          :categories="operations.categories"
          :label="$t('operations.category')"
        />
      </template>

      <div
        v-if="offersSalary"
        class="mt-5 flex items-center justify-between gap-4 rounded-xl border border-line px-4 py-3"
      >
        <div class="min-w-0">
          <div class="text-[13px] font-medium">{{ $t("operations.isSalary") }}</div>
          <div class="mt-0.5 text-[12px] text-text-faint">{{ $t("operations.isSalaryHint") }}</div>
        </div>
        <SwitchRoot
          :model-value="op.isSalary"
          :disabled="busy"
          :aria-label="$t('operations.isSalary')"
          class="relative h-5.5 w-9.5 shrink-0 rounded-full bg-surface-3 transition-colors data-[state=checked]:bg-accent disabled:opacity-45"
          @update:model-value="(value: boolean) => change({ isSalary: value })"
        >
          <SwitchThumb
            class="block size-4.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]"
          />
        </SwitchRoot>
      </div>

      <template v-if="offersBills">
        <div
          v-if="linkedBill"
          class="mt-5 flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3"
        >
          <div class="flex min-w-0 items-center gap-2 text-[13px]">
            <Pin class="size-4 shrink-0 text-warning" aria-hidden="true" />
            <span class="truncate">{{ $t("operations.paysBill", { name: linkedBill.name }) }}</span>
          </div>
          <button
            type="button"
            :disabled="busy"
            class="shrink-0 text-[12.5px] font-medium text-text-muted transition-colors hover:text-text disabled:opacity-45"
            @click="change({ billId: null })"
          >
            {{ $t("operations.notThisBill") }}
          </button>
        </div>
        <template v-else>
          <div class="mt-5 text-[13px] font-medium">{{ $t("operations.isBill") }}</div>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="bill in operations.bills"
              :key="bill.id"
              type="button"
              :disabled="busy"
              class="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-45"
              @click="change({ billId: bill.id })"
            >
              <Pin class="size-3.5" aria-hidden="true" />
              {{ bill.name }}
            </button>
          </div>
        </template>
      </template>

      <p v-if="note" class="mt-4 flex items-center gap-1.5 text-[12.5px] text-success" role="status">
        <Check class="size-3.5" aria-hidden="true" />
        {{ note }}
      </p>
      <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>
      <p v-if="confirmDelete && op.fromBank" class="mt-4 text-[12.5px] text-text-muted" role="status">
        {{ $t("operations.deleteBank") }}
      </p>

      <div class="mt-6 flex items-center justify-between">
        <button
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-45"
          :class="
            confirmDelete ? 'bg-danger-soft text-danger' : 'text-text-muted hover:bg-danger-soft hover:text-danger'
          "
          @click="remove"
        >
          {{ confirmDelete ? $t("operations.deleteSure") : $t("operations.delete") }}
        </button>
        <button
          type="button"
          class="inline-flex h-9 items-center rounded-lg border border-line px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
          @click="selected = null"
        >
          {{ $t("operations.close") }}
        </button>
      </div>
    </template>
  </AppDialog>
</template>
