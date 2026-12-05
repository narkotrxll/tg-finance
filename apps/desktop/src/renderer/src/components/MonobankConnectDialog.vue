<script setup lang="ts">
import { Check, ExternalLink, ShieldCheck, X } from "@lucide/vue";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from "reka-ui";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { MonobankTokenSchema } from "@shared/domain";
import { call, errorCode } from "../api";
import { errorText } from "../i18n";
import { memberLabel } from "../lib/family";
import { useFamilyStore } from "../stores/family";
import UiSegmented from "./UiSegmented.vue";
import { useBankStore } from "../stores/bank";
import { useBudgetStore } from "../stores/budget";
import pictureSite from "../assets/guide/monobank-1-site.svg?raw";
import picturePhone from "../assets/guide/monobank-2-phone.svg?raw";
import pictureToken from "../assets/guide/monobank-3-token.svg?raw";

const bank = useBankStore();
const budget = useBudgetStore();
const family = useFamilyStore();
const { t } = useI18n();

/** In a shared budget: whose Monobank this token is, so the cards' payments are that person's. */
const owners = computed(() => family.payers.map((m) => ({ value: m.id, label: memberLabel(m, t) })));
const owner = ref("");

const token = ref("");
const busy = ref(false);
const error = ref<string | null>(null);
/** Cards and jars added by this connection; set once Monobank accepted the token. */
const linked = ref<number | null>(null);

const tokenValid = computed(() => MonobankTokenSchema.safeParse(token.value).success);

// Every opening starts clean, and the token never outlives the dialog.
watch(
  () => bank.connectOpen,
  (open) => {
    if (!open) return;
    token.value = "";
    error.value = null;
    linked.value = null;
    owner.value = family.payers[0]?.id ?? "";
  }
);

async function connect(): Promise<void> {
  if (!tokenValid.value || busy.value) return;
  busy.value = true;
  error.value = null;
  try {
    linked.value = await bank.connectMonobank(token.value, owner.value || undefined);
    token.value = "";
    await budget.refresh();
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  } finally {
    busy.value = false;
  }
}

const steps = ["monobank.step1", "monobank.step2", "monobank.step3"] as const;
/** Drawings of the three steps (scripts/guide-images.mjs), inlined so they follow the theme. */
const pictures = [pictureSite, picturePhone, pictureToken];
</script>

<template>
  <DialogRoot v-model:open="bank.connectOpen">
    <DialogPortal>
      <DialogOverlay class="dialog-overlay fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" />
      <DialogContent
        class="dialog-content fixed top-1/2 left-1/2 z-50 max-h-[calc(100vh-48px)] w-[min(520px,calc(100vw-48px))] overflow-y-auto rounded-2xl border border-line bg-surface p-7 shadow-2xl outline-none"
      >
        <DialogClose
          class="absolute top-4 right-4 grid size-8 place-items-center rounded-lg text-text-faint transition-colors hover:bg-surface-2 hover:text-text"
          :aria-label="$t('monobank.cancel')"
        >
          <X class="size-4" aria-hidden="true" />
        </DialogClose>

        <Transition name="fade" mode="out-in">
          <!-- Done: what was linked -->
          <div v-if="linked !== null" key="done" class="flex flex-col items-center py-2 text-center">
            <div class="grid size-12 place-items-center rounded-full bg-success-soft text-success">
              <Check class="size-6" aria-hidden="true" />
            </div>
            <DialogTitle class="mt-4 text-[17px] font-semibold">{{ $t("monobank.title") }}</DialogTitle>
            <DialogDescription class="mt-1.5 text-[13.5px] text-text-muted">
              {{ linked > 0 ? $t("monobank.done", { n: linked }, linked) : $t("monobank.alreadyLinked") }}
            </DialogDescription>
            <ul class="mt-5 w-full space-y-1.5 text-left">
              <li
                v-for="(account, index) in bank.state.accounts"
                :key="account.id"
                class="rise-in flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-[13px]"
                :style="{ '--stagger': index }"
              >
                <span class="truncate font-medium">{{ account.name }}</span>
                <span class="shrink-0 text-text-faint">{{ account.isJar ? $t("bank.jar") : account.currency }}</span>
              </li>
            </ul>
            <p class="mt-4 text-[12.5px] text-text-faint">{{ $t("monobank.firstSync") }}</p>
            <DialogClose
              class="mt-6 inline-flex h-9 items-center rounded-lg bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover"
            >
              {{ $t("setup.finish") }}
            </DialogClose>
          </div>

          <!-- The guide and the token -->
          <form v-else key="guide" @submit.prevent="connect">
            <DialogTitle class="pr-8 text-[17px] font-semibold tracking-[-0.01em]">
              {{ $t("monobank.title") }}
            </DialogTitle>
            <DialogDescription class="mt-1.5 text-[13.5px] text-text-muted">{{
              $t("monobank.intro")
            }}</DialogDescription>

            <div class="mt-5 grid grid-cols-3 gap-2" aria-hidden="true">
              <div v-for="(picture, index) in pictures" :key="index" class="relative">
                <div class="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full" v-html="picture" />
                <span
                  class="tabular absolute top-1.5 left-1.5 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-semibold text-on-accent"
                >
                  {{ index + 1 }}
                </span>
              </div>
            </div>

            <ol class="mt-5 space-y-3.5">
              <li v-for="(step, index) in steps" :key="step" class="flex gap-3">
                <span
                  class="tabular grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent-text"
                >
                  {{ index + 1 }}
                </span>
                <div class="pt-0.5 text-[13.5px]">
                  {{ $t(step) }}
                  <button
                    v-if="index === 0"
                    type="button"
                    class="mt-2 flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[12.5px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
                    @click="call('app:openExternal', 'monobankApi')"
                  >
                    <ExternalLink class="size-3.5" aria-hidden="true" />
                    {{ $t("monobank.step1Button") }}
                  </button>
                </div>
              </li>
              <li class="flex gap-3">
                <span
                  class="tabular grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent-text"
                >
                  4
                </span>
                <label class="min-w-0 flex-1 pt-0.5 text-[13.5px]" for="monobank-token">
                  {{ $t("monobank.step4") }}
                  <input
                    id="monobank-token"
                    v-model="token"
                    type="password"
                    autocomplete="off"
                    spellcheck="false"
                    :aria-label="$t('monobank.tokenLabel')"
                    class="mt-2 h-10 w-full rounded-lg border border-line bg-bg-subtle px-3 font-mono text-[13px] transition-colors outline-none focus:border-accent"
                  />
                </label>
              </li>
            </ol>

            <div v-if="owners.length > 0 && owner" class="mt-5 flex items-center justify-between gap-3">
              <span class="text-[13px] font-medium">{{ $t("monobank.whose") }}</span>
              <UiSegmented v-model="owner" :options="owners" :label="$t('monobank.whose')" />
            </div>

            <p class="mt-5 flex gap-2 rounded-xl bg-surface-2 px-3.5 py-3 text-[12.5px] text-text-muted">
              <ShieldCheck class="mt-px size-4 shrink-0 text-success" aria-hidden="true" />
              {{ $t("monobank.safe") }}
            </p>

            <p v-if="error" class="mt-4 text-[12.5px] text-danger" role="alert">{{ error }}</p>

            <div class="mt-6 flex justify-end gap-2">
              <DialogClose
                type="button"
                class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
              >
                {{ $t("monobank.cancel") }}
              </DialogClose>
              <button
                type="submit"
                :disabled="!tokenValid || busy"
                class="inline-flex h-9 items-center rounded-lg bg-accent px-5 text-[13px] font-semibold text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
              >
                {{ $t("monobank.connect") }}
              </button>
            </div>
          </form>
        </Transition>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
