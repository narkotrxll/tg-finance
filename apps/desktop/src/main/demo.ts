/**
 * Made-up data for `npm run dev:demo` and screenshots: a household in the middle of a pay
 * period, with everyday spending back to the previous period. It lives in an in-memory database only.
 */
import type { DatabaseInstance } from "@bublik/core/db/types.js";
import { transactions } from "@bublik/core/db/schema.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { Language } from "@shared/domain";

export const DEMO_HOUSEHOLD = "demo";

const DAY = 24 * 60 * 60 * 1000;
/** How far back the made-up history goes: enough for the previous period to have one before it. */
const HISTORY_DAYS = 90;

/** Everyday habits behind the history: every `every` days, shifted by `offset`. */
const HABITS: {
  every: number;
  offset: number;
  hour: number;
  amount: number;
  title: string;
  category: string;
  card?: boolean;
}[] = [
  { every: 1, offset: 0, hour: 8, amount: 70_00, title: "coffee", category: "fun_food" },
  { every: 2, offset: 1, hour: 13, amount: 240_00, title: "lunch", category: "fun_food", card: true },
  { every: 3, offset: 0, hour: 19, amount: 960_00, title: "groceries", category: "groceries", card: true },
  { every: 4, offset: 2, hour: 18, amount: 610_00, title: "market", category: "groceries", card: true },
  { every: 3, offset: 1, hour: 9, amount: 175_00, title: "taxi", category: "transport", card: true },
  { every: 7, offset: 3, hour: 21, amount: 480_00, title: "cinema", category: "entertainment", card: true },
  { every: 11, offset: 5, hour: 17, amount: 320_00, title: "pharmacy", category: "health" },
];

const TITLES: Record<Language, Record<string, string>> = {
  uk: {
    coffee: "Кава з собою",
    groceries: "Сільпо",
    taxi: "Uklon",
    lunch: "Обід біля роботи",
    pharmacy: "Аптека",
    cinema: "Кіно",
    market: "АТБ",
    headphones: "Навушники",
    partner: "Олена К.",
  },
  ru: {
    coffee: "Кофе с собой",
    groceries: "Сильпо",
    taxi: "Uklon",
    lunch: "Обед возле работы",
    pharmacy: "Аптека",
    cinema: "Кино",
    market: "АТБ",
    headphones: "Наушники",
    partner: "Елена К.",
  },
  en: {
    coffee: "Coffee to go",
    groceries: "Silpo",
    taxi: "Uklon",
    lunch: "Lunch near work",
    pharmacy: "Pharmacy",
    cinema: "Cinema",
    market: "ATB",
    headphones: "Headphones",
    partner: "Olena K.",
  },
};

export async function seedDemo(
  db: DatabaseInstance,
  finance: FinanceService,
  language: Language,
  now: Date = new Date()
): Promise<void> {
  // Payday nine days ahead, so the period is about two thirds done
  const payday = new Date(now.getTime() + 9 * DAY);
  await finance.setIncome({
    userId: DEMO_HOUSEHOLD,
    monthlyIncomeCents: 48_000_00,
    paydayDayOfMonth: Math.min(payday.getDate(), 28),
    currency: "UAH",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Kyiv",
    language,
  });
  await finance.addFixedObligation({
    userId: DEMO_HOUSEHOLD,
    name: language === "en" ? "Rent" : "Оренда",
    amountCents: 14_000_00,
    category: "housing",
    dueDayOfMonth: 1,
  });

  const titles = TITLES[language];
  // Card payments look like the Monobank sync stores them; the rest were typed by hand.
  const card = language === "en" ? "Black ••4242" : language === "ru" ? "Чёрная ••4242" : "Чорна ••4242";
  type Item = { daysAgo: number; hour: number; amount: number; title: string; category: string; card?: boolean };
  const spending: (Item & { kind?: "transfer" })[] = [
    { daysAgo: 0, hour: 8, amount: 75_00, title: titles["coffee"]!, category: "fun_food" },
    { daysAgo: 0, hour: 13, amount: 245_00, title: titles["lunch"]!, category: "fun_food", card: true },
    { daysAgo: 1, hour: 19, amount: 1_124_50, title: titles["groceries"]!, category: "groceries", card: true },
    { daysAgo: 1, hour: 9, amount: 168_00, title: titles["taxi"]!, category: "transport", card: true },
    {
      daysAgo: 2,
      hour: 20,
      amount: 1_500_00,
      title: titles["partner"]!,
      category: "transfers",
      card: true,
      kind: "transfer",
    },
    { daysAgo: 2, hour: 18, amount: 386_40, title: titles["pharmacy"]!, category: "health" },
    { daysAgo: 3, hour: 21, amount: 520_00, title: titles["cinema"]!, category: "entertainment", card: true },
    { daysAgo: 4, hour: 17, amount: 863_20, title: titles["market"]!, category: "groceries", card: true },
  ];
  const insert = async (item: Item & { kind?: "transfer" }, createdAt: Date) => {
    await db.insert(transactions).values({
      userId: DEMO_HOUSEHOLD,
      memberId: DEMO_HOUSEHOLD,
      amount: item.amount,
      itemName: item.title,
      category: item.category,
      status: "approved_spent",
      kind: item.kind ?? "expense",
      direction: "out",
      ...(item.card ? { source: "monobank", cardLabel: card, counterName: item.title } : {}),
      createdAt,
    });
  };
  for (const item of spending) {
    const createdAt = new Date(now.getTime() - item.daysAgo * DAY);
    createdAt.setHours(item.hour, 15, 0, 0);
    if (createdAt > now) createdAt.setTime(now.getTime() - 60_000);
    await insert(item, createdAt);
  }

  // Older days of this period and the whole previous one, so Analytics has something to compare.
  // The previous period spent a little more, so the comparison shows an improvement.
  const periodStart = (await finance.getBudgetPeriodStart(DEMO_HOUSEHOLD, now)) ?? new Date(now.getTime() - 21 * DAY);
  for (let daysAgo = 5; daysAgo <= HISTORY_DAYS; daysAgo++) {
    const day = new Date(now.getTime() - daysAgo * DAY);
    const scale = day < periodStart ? 1.15 : 1;
    for (const habit of HABITS) {
      if ((daysAgo + habit.offset) % habit.every !== 0) continue;
      // A steady wobble instead of random numbers, so screenshots stay the same
      const wobble = 1 + (((daysAgo * 37 + habit.offset * 11) % 9) - 4) / 20;
      const createdAt = new Date(day);
      createdAt.setHours(habit.hour, 10 + ((daysAgo * 7) % 40), 0, 0);
      await insert(
        {
          daysAgo,
          hour: habit.hour,
          amount: Math.round((habit.amount * scale * wobble) / 100) * 100,
          title: titles[habit.title]!,
          category: habit.category,
          card: habit.card,
        },
        createdAt
      );
    }
  }

  // An impulse purchase the household thought over and skipped
  const impulse = await finance.createPendingTransaction({
    userId: DEMO_HOUSEHOLD,
    amountCents: 1_899_00,
    itemName: titles["headphones"]!,
    category: "electronics",
  });
  await finance.cancelTransactionAndSave(impulse.id);
}
