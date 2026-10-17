import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { DEFAULT_SETTINGS, type Settings, type SettingsPatch } from "@shared/domain";
import { resolveLanguage } from "@shared/language";
import { call } from "../api";

export const useSettingsStore = defineStore("settings", () => {
  const settings = ref<Settings>({ ...DEFAULT_SETTINGS });
  const systemLanguages = ref<readonly string[]>(navigator.languages);

  /** The language the UI shows now. */
  const language = computed(() => resolveLanguage(settings.value.language, systemLanguages.value));

  async function load(): Promise<void> {
    settings.value = await call("settings:get");
  }

  async function update(patch: SettingsPatch): Promise<void> {
    const previous = settings.value;
    settings.value = { ...settings.value, ...patch }; // optimistic: switches feel instant
    try {
      settings.value = await call("settings:update", patch);
    } catch (error) {
      settings.value = previous;
      throw error;
    }
  }

  function setSystemLanguages(languages: readonly string[]): void {
    if (languages.length > 0) systemLanguages.value = languages;
  }

  return { settings, language, load, update, setSystemLanguages };
});
