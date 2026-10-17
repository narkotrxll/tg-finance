// Links into the Mini App. It needs the public HTTPS address (PUBLIC_URL); without it there is no app.
import type { Api } from "grammy";
import { env } from "../config/env.js";
import { SupportedLanguage, t } from "@bublik/core/i18n/translations.js";

/** Full URL of an app screen, or null when the app is not available. */
export function miniAppUrl(query = ""): string | null {
  if (!env.PUBLIC_URL) return null;
  return `${env.PUBLIC_URL}/app/${query ? `?${query}` : ""}`;
}

/** Puts the "💰 Budget" button next to the message field of this chat (or the default for everyone). */
export async function setMiniAppMenuButton(api: Api, lang: SupportedLanguage, chatId?: number | string): Promise<void> {
  const url = miniAppUrl();
  if (!url) return;
  await api.setChatMenuButton({
    ...(chatId !== undefined ? { chat_id: Number(chatId) } : {}),
    menu_button: { type: "web_app", text: t(lang, "webapp_menu_button"), web_app: { url } },
  });
}
