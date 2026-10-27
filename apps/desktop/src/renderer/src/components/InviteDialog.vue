<script setup lang="ts">
import { Check, Copy } from "@lucide/vue";
import { ref, watch } from "vue";
import type { Invite } from "@shared/domain";
import { FORMAT_LOCALES } from "@shared/language";
import { errorCode } from "../api";
import { errorText } from "../i18n";
import { useFamilyStore } from "../stores/family";
import { useSettingsStore } from "../stores/settings";
import AppDialog from "./AppDialog.vue";

/** A fresh invite each time it opens: the partner sends the command to the bot to join the budget. */
const open = defineModel<boolean>("open", { required: true });

const family = useFamilyStore();
const settings = useSettingsStore();
const invite = ref<Invite | null>(null);
const error = ref<string | null>(null);
const copied = ref(false);
const command = ref<HTMLElement | null>(null);

watch(open, async (isOpen) => {
  if (!isOpen) return;
  invite.value = null;
  error.value = null;
  copied.value = false;
  try {
    invite.value = await family.invite();
  } catch (failure) {
    error.value = errorText(errorCode(failure), failure instanceof Error ? failure.message : undefined);
  }
});

const expires = (iso: string) =>
  new Intl.DateTimeFormat(FORMAT_LOCALES[settings.language], {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

async function copy(): Promise<void> {
  if (!invite.value) return;
  try {
    await navigator.clipboard.writeText(invite.value.command);
    copied.value = true;
  } catch {
    // Without the clipboard the command is selected, ready for Ctrl+C.
    const selection = window.getSelection();
    if (command.value && selection) selection.selectAllChildren(command.value);
  }
}
</script>

<template>
  <AppDialog
    v-model:open="open"
    :title="$t('family.inviteTitle')"
    :description="$t('family.inviteHint')"
    :close-label="$t('operations.close')"
    :width="480"
  >
    <div v-if="!invite && !error" class="skeleton mt-5 h-12 rounded-xl" aria-busy="true" />
    <template v-else-if="invite">
      <div class="mt-5 flex items-center gap-2 rounded-xl border border-line bg-bg-subtle py-1.5 pr-1.5 pl-4">
        <code ref="command" class="min-w-0 flex-1 truncate font-mono text-[13.5px] select-all">{{
          invite.command
        }}</code>
        <button
          type="button"
          class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold transition-colors"
          :class="copied ? 'bg-success-soft text-success' : 'bg-accent text-on-accent hover:bg-accent-hover'"
          @click="copy"
        >
          <Check v-if="copied" class="size-3.5" aria-hidden="true" />
          <Copy v-else class="size-3.5" aria-hidden="true" />
          {{ copied ? $t("family.copied") : $t("family.copy") }}
        </button>
      </div>
      <p class="mt-2 text-[12px] text-text-faint">
        {{ $t("family.inviteExpires", { time: expires(invite.expiresAt) }) }}
      </p>
    </template>
    <p v-if="error" class="mt-5 text-[12.5px] text-danger" role="alert">{{ error }}</p>
    <div class="mt-6 flex justify-end">
      <button
        type="button"
        class="inline-flex h-9 items-center rounded-lg px-4 text-[13px] font-medium text-text-muted transition-colors hover:bg-surface-2 hover:text-text"
        @click="open = false"
      >
        {{ $t("operations.close") }}
      </button>
    </div>
  </AppDialog>
</template>
