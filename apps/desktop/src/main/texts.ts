/** The few words the main process shows itself: the tray menu and desktop notifications. */
import type { Language } from "@shared/domain";

export interface MainTexts {
  appName: string;
  open: string;
  addExpense: string;
  quit: string;
  /** Tray tooltip with today's limit. */
  canSpend: (amount: string) => string;
  over: (amount: string) => string;
  income: string;
  categoryLimit: (category: string, spent: string, limit: string) => string;
  /** A household member's own limit; a null name is the owner who has not given one. */
  memberLimit: (name: string | null, spent: string, limit: string) => string;
  many: (n: number) => string;
  manyBody: string;
  inTray: string;
  inTrayBody: string;
  updateReady: (version: string) => string;
  updateReadyBody: string;
  /** The reminder when the time to think a purchase over is up. */
  stillWant: (title: string, amount: string) => string;
  stillWantBody: string;
}

const plural = (n: number, forms: [string, string, string]) => {
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return forms[2];
  if (ones === 1) return forms[0];
  return ones >= 2 && ones <= 4 ? forms[1] : forms[2];
};

export const MAIN_TEXTS: Record<Language, MainTexts> = {
  uk: {
    appName: "Бублик",
    open: "Відкрити Бублик",
    addExpense: "Додати витрату",
    quit: "Вийти",
    canSpend: (amount) => `Можна витратити сьогодні ще ${amount}`,
    over: (amount) => `Понад денний ліміт на ${amount}`,
    income: "Надходження",
    categoryLimit: (category, spent, limit) => `«${category}»: ${spent} з ${limit}`,
    memberLimit: (name, spent, limit) =>
      name ? `${name}: ${spent} з ${limit} особистого ліміту` : `Особистий ліміт: ${spent} з ${limit}`,
    many: (n) => `${n} ${plural(n, ["нова операція", "нові операції", "нових операцій"])} з карток`,
    manyBody: "Подивіться їх в «Операціях».",
    inTray: "Бублик працює в треї",
    inTrayBody: "Картки й далі оновлюються. Вийти можна з меню значка в треї.",
    updateReady: (version) => `Бублик ${version} завантажено`,
    updateReadyBody: "Нова версія встановиться, коли ви закриєте програму. Або перезапустіть її в налаштуваннях.",
    stillWant: (title, amount) => `Досі хочете ${title} за ${amount}?`,
    stillWantBody: "15 хвилин минуло. Вирішіть у «Сьогодні»: купити чи відмовитися.",
  },
  ru: {
    appName: "Бублик",
    open: "Открыть Бублик",
    addExpense: "Добавить трату",
    quit: "Выйти",
    canSpend: (amount) => `Можно потратить сегодня ещё ${amount}`,
    over: (amount) => `Сверх дневного лимита на ${amount}`,
    income: "Поступление",
    categoryLimit: (category, spent, limit) => `«${category}»: ${spent} из ${limit}`,
    memberLimit: (name, spent, limit) =>
      name ? `${name}: ${spent} из ${limit} личного лимита` : `Личный лимит: ${spent} из ${limit}`,
    many: (n) => `${n} ${plural(n, ["новая операция", "новые операции", "новых операций"])} с карт`,
    manyBody: "Посмотрите их в «Операциях».",
    inTray: "Бублик работает в трее",
    inTrayBody: "Карты продолжают обновляться. Выйти можно из меню значка в трее.",
    updateReady: (version) => `Бублик ${version} скачан`,
    updateReadyBody: "Новая версия установится, когда вы закроете программу. Или перезапустите её в настройках.",
    stillWant: (title, amount) => `Всё ещё хотите ${title} за ${amount}?`,
    stillWantBody: "15 минут прошло. Решите в «Сегодня»: купить или отказаться.",
  },
  en: {
    appName: "Bublik",
    open: "Open Bublik",
    addExpense: "Add an expense",
    quit: "Quit",
    canSpend: (amount) => `${amount} left to spend today`,
    over: (amount) => `${amount} over today's limit`,
    income: "Money in",
    categoryLimit: (category, spent, limit) => `${category}: ${spent} of ${limit}`,
    memberLimit: (name, spent, limit) =>
      name ? `${name}: ${spent} of ${limit} personal limit` : `Personal limit: ${spent} of ${limit}`,
    many: (n) => `${n} new card ${n === 1 ? "operation" : "operations"}`,
    manyBody: "See them in Operations.",
    inTray: "Bublik is still running in the tray",
    inTrayBody: "Cards keep updating. Quit from the tray icon's menu.",
    updateReady: (version) => `Bublik ${version} is downloaded`,
    updateReadyBody: "The new version installs when you quit the app, or restart it from Settings.",
    stillWant: (title, amount) => `Still want ${title} for ${amount}?`,
    stillWantBody: "15 minutes are up. Decide on Today: buy it or let it go.",
  },
};
