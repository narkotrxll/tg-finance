<script setup lang="ts">
import { UserMinus } from "@lucide/vue";
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { PARTNER_ALERTS, type FamilyMember, type PartnerAlerts } from "@shared/domain";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { memberLabel } from "../lib/family";
import { currencySymbol } from "../lib/format";
import { parseAmountCents } from "../lib/money-input";
import { useBudgetStore } from "../stores/budget";
import { useFamilyStore } from "../stores/family";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";
import UiSegmented from "./UiSegmented.vue";

/** A new member by name, or one member's name, own limit, Telegram messages and leaving. */
const target = defineModel<FamilyMember | "new" | null>({ required: true });

const { t } = useI18n();
const family = useFamilyStore();
const budget = useBudgetStore();
const settings = useSettingsStore();

const open = computed({
  get: () => target.value !== null,
  set: (value: boolean) => {
    if (!value) target.value = null;
  },
});
const member = computed(() => (target.value === "new" ? null : target.value));
const currency = computed(() => budget.summary?.currency ?? "UAH");

const name = ref("");
const limit = ref("");
const alerts = ref<PartnerAlerts>("large");
const busy = ref(false);
const error = ref<string | null>(null);
const confirmRemove = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);

const limitCents = computed(() => (limit.value.trim() === "" ? null : parseAmountCents(limit.value)));
const limitValid = computed(() => limit.value.trim() === "" || limitCents.value !== null);
const canSave = computed(() => name.value.trim() !== "" && limitValid.value && !busy.value);
/** Telegram messages only exist for someone with Telegram, in a budget the bot serves. */
const showsAlerts = computed(
  () => member.value !== null && !member.value.local && family.family?.botDatabase === true && family.payers.length > 1
);
const alertOptions = computed(() =>
  PARTNER_ALERTS.map((value) => ({ value, label: t(`family.alertOptions.${value}`) }))
);

// Opened once per member: a refresh behind the dialog does not overwrite what is being typed.
watch(
  () => (target.value === "new" ? "new" : (target.value?.id ?? null)),
  async (key) => {
    if (key === null) return;
    const m = member.value;
    name.value = m?.name ?? "";
    limit.value = m?.limit ? String(m.limit / 100) : "";
    alerts.value = m?.alerts ?? "large";
    error.value = null;
    confirmRemove.value = false;
    await nextTick();
    nameInput.value?.focus();
  }
);

async function run(action: () => Promise<unknown>): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await action();
    target.value = null;
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

function save(): void {
  if (!canSave.value) return;
  const m = member.value;
  const newName = name.value.trim();
  void run(async () => {
    if (!m) {
      const { id } = await family.addMember(newName);
      if (limitCents.value) await family.setLimit(id, limitCents.value);
      return;
    }
    if (newName !== (m.name ?? "")) await family.rename(m.id, newName);
    if ((limitCents.value ?? null) !== m.limit) await family.setLimit(m.id, limitCents.value);
    if (showsAlerts.value && alerts.value !== m.alerts) await family.setAlerts(m.id, alerts.value);
  });
}

function remove(): void {
  const m = member.value;
  if (!m) return;
  if (!confirmRemove.value) {
    confirmRemove.value = true;
    return;
  }
  void run(() => family.remove(m.id));
}

const inputClass =
  "mt-1.5 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 text-[13.5px] outline-none placeholder:text-text-faint focus:border-accent";
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="member ? memberLabel(member, t) : $t('family.addTitle')"
    :description="member ? undefined : $t('family.addHint')"
    :close-label="$t('operations.close')"
    :width="440"
  >
    <form class="mt-5 space-y-4" @submit.prevent="save">
      <label class="block text-[13px] font-medium">
        {{ $t("family.name") }}
        <input
          ref="nameInput"
          v-model="name"
          type="text"
          maxlength="40"
          autocomplete="off"
          :placeholder="$t('family.namePlaceholder')"
          :class="inputClass"
        />
      </label>
      <label class="block text-[13px] font-medium">
        {{ $t("family.limit") }}
        <span class="relative block">
          <input
            v-model="limit"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            :aria-invalid="!limitValid"
            :class="[inputClass, 'tabular pr-8']"
          />
          <span class="pointer-events-none absolute inset-y-0 right-3 mt-1.5 grid place-items-center text-text-faint">
            {{ currencySymbol(currency, settings.language) }}
          </span>
        </span>
        <span class="mt-1.5 block text-[12px] font-normal text-text-faint">{{ $t("family.limitHint") }}</span>
      </label>
      <div v-if="showsAlerts">
        <div class="text-[13px] font-medium">{{ $t("family.alerts") }}</div>
        <UiSegmented v-model="alerts" :options="alertOptions" :label="$t('family.alerts')" class="mt-1.5" />
        <p class="mt-1.5 text-[12px] text-text-faint">{{ $t(`family.alertHints.${alerts}`) }}</p>
      </div>

      <p v-if="error" class="text-[12.5px] text-danger" role="alert">{{ error }}</p>
      <p v-if="confirmRemove" class="text-[12.5px] text-text-muted">{{ $t("family.removeHint") }}</p>

      <div class="flex items-center gap-2 pt-2">
        <button
          v-if="member && !member.owner"
          type="button"
          :disabled="busy"
          class="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-45"
          :class="
            confirmRemove ? 'bg-danger-soft text-danger' : 'text-text-muted hover:bg-danger-soft hover:text-danger'
          "
          @click="remove"
        >
          <UserMinus class="size-4" aria-hidden="true" />
          {{ confirmRemove ? $t("family.removeSure") : $t("family.remove") }}
        </button>
        <div class="ml-auto flex gap-2">
          <button
            type="button"
            class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
            @click="target = null"
          >
            {{ $t("operations.cancel") }}
          </button>
          <button
            type="submit"
            :disabled="!canSave"
            class="inline-flex h-9 items-center rounded-lg bg-accent px-4 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-45"
          >
            {{ member ? $t("plans.save") : $t("family.add") }}
          </button>
        </div>
      </div>
    </form>
  </AppDialog>
</template>
