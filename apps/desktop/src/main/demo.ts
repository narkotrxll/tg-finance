/**
 * Made-up data for `npm run dev:demo` and screenshots: a household in the middle of a pay
 * period, with everyday spending back to the previous period. It lives in an in-memory database only.
 */
import { eq } from "drizzle-orm";
import type { DatabaseInstance } from "@bublik/core/db/types.js";
import { householdMembers, monobankAccounts, transactions } from "@bublik/core/db/schema.js";
import type { FinanceService } from "@bublik/core/engine/service.js";
import { encryptSecret } from "@bublik/core/security/secrets.js";
import type { Language } from "@shared/domain";

export const DEMO_HOUSEHOLD = "demo";
/** The partner who shares the demo budget, as a Telegram member who joined by an invite. */
const DEMO_PARTNER = "demo-partner";
const FAMILY = {
  uk: { owner: "Сашко", partner: "Олена" },
  ru: { owner: "Саша", partner: "Лена" },
  en: { owner: "Sasha", partner: "Olena" },
};
/** What the partner usually pays for. */
const PARTNER_PAYS = new Set(["market", "pharmacy"]);

const DAY = 24 * 60 * 60 * 1000;
/** How far back the made-up history goes: enough for the previous period to have one before it. */
const HISTORY_DAYS = 90;

type Named = Record<Language, string>;

const BILLS: {
  name: Named;
  amount: number;
  category: "housing" | "utilities" | "sub" | "debt";
  dueDay: number;
  paid?: boolean;
  variable?: boolean;
  totalBalance?: number;
}[] = [
  { name: { uk: "Оренда", ru: "Аренда", en: "Rent" }, amount: 14_000_00, category: "housing", dueDay: 1, paid: true },
  {
    name: { uk: "Інтернет", ru: "Интернет", en: "Internet" },
    amount: 250_00,
    category: "utilities",
    dueDay: 5,
    paid: true,
  },
  {
    name: { uk: "Комуналка", ru: "Коммуналка", en: "Utilities" },
    amount: 1_850_00,
    category: "utilities",
    dueDay: 20,
    variable: true,
  },
  {
    name: { uk: "Розстрочка за телефон", ru: "Рассрочка за телефон", en: "Phone instalments" },
    amount: 1_250_00,
    category: "debt",
    dueDay: 28,
    totalBalance: 7_500_00,
  },
  {
    name: { uk: "Кредит на холодильник", ru: "Кредит на холодильник", en: "Fridge loan" },
    amount: 2_100_00,
    category: "debt",
    dueDay: 15,
    paid: true,
    totalBalance: 23_100_00,
  },
  {
    name: { uk: "Кіно й музика", ru: "Кино и музыка", en: "Films and music" },
    amount: 349_00,
    category: "sub",
    dueDay: 30,
  },
];

const GOALS: { name: Named; target: number; current: number }[] = [
  {
    name: { uk: "Відпустка в Карпатах", ru: "Отпуск в Карпатах", en: "Carpathians trip" },
    target: 40_000_00,
    current: 12_500_00,
  },
  {
    name: { uk: "Запас на чорний день", ru: "Запас на чёрный день", en: "Rainy-day fund" },
    target: 60_000_00,
    current: 21_000_00,
  },
  { name: { uk: "Ноутбук", ru: "Ноутбук", en: "Laptop" }, target: 35_000_00, current: 35_000_00 },
];

/** Linked cards: one in use on credit, so "own money" is less than the card shows; a dollar one not counted. */
const CARDS: {
  name: Named;
  pan: string;
  currency: number;
  balance: number;
  creditLimit?: number;
  tracked?: boolean;
}[] = [
  {
    name: { uk: "Чорна картка", ru: "Чёрная карта", en: "Black card" },
    pan: "4242",
    currency: 980,
    balance: 18_640_00,
  },
  {
    name: { uk: "Кредитна картка", ru: "Кредитная карта", en: "Credit card" },
    pan: "7719",
    currency: 980,
    balance: 46_310_00,
    creditLimit: 40_000_00,
  },
  {
    name: { uk: "Доларовий рахунок", ru: "Долларовый счёт", en: "Dollar account" },
    pan: "1111",
    currency: 840,
    balance: 420_00,
    tracked: false,
  },
];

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
  // Monthly bills: rent and the internet are paid this month, the rest are still ahead
  for (const bill of BILLS) {
    const created = await finance.addFixedObligation({
      userId: DEMO_HOUSEHOLD,
      name: bill.name[language],
      amountCents: bill.amount,
      category: bill.category,
      dueDayOfMonth: bill.dueDay,
      totalBalanceCents: bill.totalBalance ?? null,
    });
    if (bill.variable) await finance.bank.setObligationAmountMode(DEMO_HOUSEHOLD, created.id, "variable");
    if (bill.paid) await finance.bank.markObligationPaid(DEMO_HOUSEHOLD, created.id, now);
  }
  // Two people share the budget; the partner has a limit of their own
  const joinedAt = new Date(now.getTime() - 90 * DAY);
  await db.insert(householdMembers).values([
    {
      userId: DEMO_HOUSEHOLD,
      householdId: DEMO_HOUSEHOLD,
      role: "owner",
      displayName: FAMILY[language].owner,
      joinedAt,
    },
    {
      userId: DEMO_PARTNER,
      householdId: DEMO_HOUSEHOLD,
      role: "member",
      displayName: FAMILY[language].partner,
      partnerAlerts: "large",
      spendingLimit: 8_000_00,
      joinedAt,
    },
  ]);
  // Cards as the Monobank sync leaves them, balances refreshed a few minutes ago; the white one is the partner's
  for (const [index, card] of CARDS.entries()) {
    await db.insert(monobankAccounts).values({
      userId: DEMO_HOUSEHOLD,
      memberId: index === 1 ? DEMO_PARTNER : DEMO_HOUSEHOLD,
      token: encryptSecret("demo"),
      accountName: card.name[language],
      accountId: `demo-${index}`,
      maskedPan: `537541******${card.pan}`,
      currencyCode: card.currency,
      accountType: index === 1 ? "white" : "black",
      isTracked: card.tracked ?? true,
      balance: card.balance,
      creditLimit: card.creditLimit ?? 0,
      lastSyncTime: Math.floor(now.getTime() / 1000) - 240,
      balanceUpdatedAt: Math.floor(now.getTime() / 1000) - 240,
    });
  }
  // Last month's salary came to the card, so the budget knows the employer and the day
  const lastSalary = new Date(payday);
  lastSalary.setMonth(lastSalary.getMonth() - 1);
  lastSalary.setHours(10, 5, 0, 0);
  const employer = language === "en" ? "Svitanok LLC" : "ТОВ «Світанок»";
  await db.insert(transactions).values({
    userId: DEMO_HOUSEHOLD,
    memberId: DEMO_HOUSEHOLD,
    amount: 48_000_00,
    itemName: employer,
    counterName: employer,
    category: "income",
    status: "approved_spent",
    kind: "income",
    direction: "in",
    isSalary: true,
    source: "monobank",
    cardLabel: `${CARDS[0]!.name[language]} ••${CARDS[0]!.pan}`,
    createdAt: lastSalary,
  });
  // Limits on a few categories, so the Today card and Analytics show them
  await finance.setCategoryLimit(DEMO_HOUSEHOLD, "groceries", 14_000_00);
  await finance.setCategoryLimit(DEMO_HOUSEHOLD, "fun_food", 5_000_00);
  await finance.setCategoryLimit(DEMO_HOUSEHOLD, "subscriptions", 600_00);
  for (const goal of GOALS) {
    await finance.createGoal({
      userId: DEMO_HOUSEHOLD,
      name: goal.name[language],
      targetAmountCents: goal.target,
      initialAmountCents: goal.current,
    });
  }

  const titles = TITLES[language];
  // Card payments look like the Monobank sync stores them; the rest were typed by hand.
  const card = language === "en" ? "Black ••4242" : language === "ru" ? "Чёрная ••4242" : "Чорна ••4242";
  const partnerCard = `${CARDS[1]!.name[language]} ••${CARDS[1]!.pan}`;
  type Item = {
    daysAgo: number;
    hour: number;
    amount: number;
    title: string;
    category: string;
    card?: boolean;
    partner?: boolean;
  };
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
    { daysAgo: 2, hour: 18, amount: 386_40, title: titles["pharmacy"]!, category: "health", partner: true },
    { daysAgo: 3, hour: 21, amount: 520_00, title: titles["cinema"]!, category: "entertainment", card: true },
    {
      daysAgo: 4,
      hour: 17,
      amount: 863_20,
      title: titles["market"]!,
      category: "groceries",
      card: true,
      partner: true,
    },
    // An instalment Monobank takes from the card; "Find credits" in Plans offers to add it as a debt.
    { daysAgo: 3, hour: 7, amount: 899_00, title: "Оплата частинами", category: "general", card: true },
  ];
  const insert = async (item: Item & { kind?: "transfer" }, createdAt: Date) => {
    await db.insert(transactions).values({
      userId: DEMO_HOUSEHOLD,
      memberId: item.partner ? DEMO_PARTNER : DEMO_HOUSEHOLD,
      amount: item.amount,
      itemName: item.title,
      category: item.category,
      status: "approved_spent",
      kind: item.kind ?? "expense",
      direction: "out",
      ...(item.card
        ? { source: "monobank", cardLabel: item.partner ? partnerCard : card, counterName: item.title }
        : {}),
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
          partner: PARTNER_PAYS.has(habit.title),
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
  // And one still being thought over, shown on Today with its buttons
  const sneakers = { uk: "Кросівки", ru: "Кроссовки", en: "Trainers" }[language];
  const thinking = await finance.createPendingTransaction({
    userId: DEMO_HOUSEHOLD,
    amountCents: 3_200_00,
    itemName: sneakers,
    category: "clothes",
  });
  await db
    .update(transactions)
    .set({ createdAt: new Date(now.getTime() - 6 * 60_000) })
    .where(eq(transactions.id, thinking.id));
}
