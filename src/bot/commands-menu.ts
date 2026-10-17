import fs from "node:fs";
import { createHash } from "node:crypto";
import type { Api } from "grammy";
import { SupportedLanguage } from "@bublik/core/i18n/translations.js";

/**
 * Commands shown in Telegram's "Menu" button, per interface language.
 */
export const BOT_COMMANDS: Record<SupportedLanguage, { command: string; description: string }[]> = {
  en: [
    { command: "status", description: "📊 Today's limit and budget" },
    { command: "stats", description: "📈 Spending analytics" },
    { command: "history", description: "📜 Recent transactions" },
    { command: "undo", description: "↩️ Undo the last purchase" },
    { command: "goals", description: "🎯 Goals and piggy banks" },
    { command: "goal", description: "➕ Create a goal" },
    { command: "debts", description: "💳 Debts and loans" },
    { command: "snowball", description: "❄️ Debt payoff plan" },
    { command: "list_fixed", description: "📋 Fixed monthly payments" },
    { command: "income", description: "💵 Add extra income" },
    { command: "settings", description: "⚙️ Settings" },
    { command: "language", description: "🌐 Change language" },
    { command: "monobank", description: "🏦 Monobank cards" },
    { command: "family", description: "👨‍👩‍👧 Family: shared budget" },
    { command: "cancel", description: "❌ Cancel the current action" },
    { command: "help", description: "💡 How to use the bot" },
    { command: "start", description: "🏠 Main menu" },
  ],
  uk: [
    { command: "status", description: "📊 Ліміт на сьогодні та бюджет" },
    { command: "stats", description: "📈 Аналітика витрат" },
    { command: "history", description: "📜 Останні операції" },
    { command: "undo", description: "↩️ Скасувати останню покупку" },
    { command: "goals", description: "🎯 Цілі та скарбнички" },
    { command: "goal", description: "➕ Створити ціль" },
    { command: "debts", description: "💳 Борги та кредити" },
    { command: "snowball", description: "❄️ План погашення боргів" },
    { command: "list_fixed", description: "📋 Обов'язкові щомісячні платежі" },
    { command: "income", description: "💵 Додати дохід" },
    { command: "settings", description: "⚙️ Налаштування" },
    { command: "language", description: "🌐 Змінити мову" },
    { command: "monobank", description: "🏦 Картки Monobank" },
    { command: "family", description: "👨‍👩‍👧 Сім'я: спільний бюджет" },
    { command: "cancel", description: "❌ Скасувати поточну дію" },
    { command: "help", description: "💡 Як користуватися ботом" },
    { command: "start", description: "🏠 Головне меню" },
  ],
  ru: [
    { command: "status", description: "📊 Лимит на сегодня и бюджет" },
    { command: "stats", description: "📈 Аналитика расходов" },
    { command: "history", description: "📜 Последние операции" },
    { command: "undo", description: "↩️ Отменить последнюю покупку" },
    { command: "goals", description: "🎯 Цели и копилки" },
    { command: "goal", description: "➕ Создать цель" },
    { command: "debts", description: "💳 Долги и кредиты" },
    { command: "snowball", description: "❄️ План погашения долгов" },
    { command: "list_fixed", description: "📋 Обязательные ежемесячные платежи" },
    { command: "income", description: "💵 Добавить доход" },
    { command: "settings", description: "⚙️ Настройки" },
    { command: "language", description: "🌐 Сменить язык" },
    { command: "monobank", description: "🏦 Карты Monobank" },
    { command: "family", description: "👨‍👩‍👧 Семья: общий бюджет" },
    { command: "cancel", description: "❌ Отменить текущее действие" },
    { command: "help", description: "💡 Как пользоваться ботом" },
    { command: "start", description: "🏠 Главное меню" },
  ],
};

/** Fingerprint of the menu for a given bot, so restarts don't re-send identical commands. */
export function commandMenuFingerprint(botId: string): string {
  return createHash("sha256")
    .update(botId + JSON.stringify(BOT_COMMANDS))
    .digest("hex");
}

function readFileOrEmpty(file: string): string {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

/**
 * Registers the command menu: English by default, Ukrainian and Russian for matching Telegram clients.
 * With `stateFile` the menu is sent only when it changed — Telegram rate-limits frequent updates
 * (e.g. many restarts in `npm run dev`).
 */
export async function registerCommandMenu(
  api: Pick<Api, "setMyCommands">,
  options: { stateFile?: string; botId?: string } = {}
): Promise<"updated" | "unchanged"> {
  const fingerprint = commandMenuFingerprint(options.botId ?? "");
  if (options.stateFile && readFileOrEmpty(options.stateFile) === fingerprint) {
    return "unchanged";
  }

  await api.setMyCommands(BOT_COMMANDS.en);
  await api.setMyCommands(BOT_COMMANDS.uk, { language_code: "uk" });
  await api.setMyCommands(BOT_COMMANDS.ru, { language_code: "ru" });

  if (options.stateFile) {
    fs.writeFileSync(options.stateFile, fingerprint + "\n");
  }
  return "updated";
}
