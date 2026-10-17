/**
 * English UI texts, the source for every other language. Other languages are typed as
 * `Messages`; the type check and i18n.test.ts make sure no key or placeholder is missing.
 * Plurals use `one | few | many` forms, as Ukrainian and Russian need three.
 */
export const en = {
  app: {
    name: "Bublik",
    demo: "Demo data",
  },
  nav: {
    main: "Main",
    today: "Today",
    operations: "Operations",
    analytics: "Analytics",
    plans: "Plans",
    settings: "Settings",
  },
  today: {
    title: "Today",
    canSpend: "You can spend today",
    overspent: "Over today's limit",
    ofLimit: "of {amount} for today",
    spent: "Spent {amount}",
    shortfall: "{amount} short until payday",
    shortfallHint: "Spending is already above what this pay period allows. Every hryvnia saved now makes it smaller.",
    payday: "Until payday",
    days: "{n} day | {n} days | {n} days",
    week: "This week",
    weekOf: "of {amount}",
    period: "Left for the period",
    periodOf: "of {amount} free",
    onCards: "On cards",
    reserved: "{amount} set aside for bills",
    saved: "Kept from impulses",
    savedHint: "Purchases you decided not to make",
    streak: "{n} day within the limit | {n} days within the limit | {n} days within the limit",
    recent: "Latest operations",
    noRecent: "No operations in this period yet.",
    staleData: "Bank data was updated {time}",
  },
  setup: {
    title: "Your budget is not set up yet",
    text: "For now the budget is set up in your own Telegram bot. Soon you will do it right here, together with linking Monobank cards.",
    guide: "How to create your bot",
  },
  soon: {
    badge: "Coming soon",
    operations: "Every expense and income in one list, with search, filters and quick entry.",
    analytics: "Where the money goes: categories, month-to-month trends and period comparisons.",
    plans: "Goals, debts, subscriptions and bills, with a forecast until payday.",
  },
  settings: {
    title: "Settings",
    appearance: "Appearance",
    theme: "Theme",
    themes: { system: "System", dark: "Dark", light: "Light" },
    language: "Language",
    languageSystem: "System",
    about: "About",
    version: "Version {version}",
    sourceCode: "Source code",
    reportProblem: "Report a problem",
  },
  errors: {
    internalError: "Something went wrong. Please try again.",
    noBridge: "Bublik must run inside its desktop app.",
    forbidden: "This action is not allowed.",
    invalidInput: "The data looks wrong.",
  },
};

export type Messages = typeof en;
