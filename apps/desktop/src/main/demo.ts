/**
 * Made-up data for `npm run dev:demo` and screenshots: a household in the middle of a pay
 * period with a few days of everyday spending. It lives in an in-memory database only.
 */
import type { DatabaseInstance } from "@bublik/core/db/types.js";
import { transactions } from "@bublik/core/db/schema.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { Language } from "@shared/domain";

export const DEMO_HOUSEHOLD = "demo";

const DAY = 24 * 60 * 60 * 1000;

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
  const spending: { daysAgo: number; hour: number; amount: number; title: string; category: string }[] = [
    { daysAgo: 0, hour: 8, amount: 75_00, title: titles["coffee"]!, category: "fun_food" },
    { daysAgo: 0, hour: 13, amount: 245_00, title: titles["lunch"]!, category: "fun_food" },
    { daysAgo: 1, hour: 19, amount: 1_124_50, title: titles["groceries"]!, category: "groceries" },
    { daysAgo: 1, hour: 9, amount: 168_00, title: titles["taxi"]!, category: "transport" },
    { daysAgo: 2, hour: 18, amount: 386_40, title: titles["pharmacy"]!, category: "health" },
    { daysAgo: 3, hour: 21, amount: 520_00, title: titles["cinema"]!, category: "entertainment" },
    { daysAgo: 4, hour: 17, amount: 863_20, title: titles["market"]!, category: "groceries" },
  ];
  for (const item of spending) {
    const createdAt = new Date(now.getTime() - item.daysAgo * DAY);
    createdAt.setHours(item.hour, 15, 0, 0);
    if (createdAt > now) createdAt.setTime(now.getTime() - 60_000);
    await db.insert(transactions).values({
      userId: DEMO_HOUSEHOLD,
      memberId: DEMO_HOUSEHOLD,
      amount: item.amount,
      itemName: item.title,
      category: item.category,
      status: "approved_spent",
      kind: "expense",
      direction: "out",
      createdAt,
    });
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
