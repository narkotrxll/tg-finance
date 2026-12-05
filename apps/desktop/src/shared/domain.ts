/**
 * Data that crosses the IPC boundary. Amounts are integer cents, dates are ISO strings.
 */
import { z } from "zod";

export const LANGUAGES = ["uk", "ru", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

export const SettingsSchema = z.object({
  theme: z.enum(["system", "dark", "light"]),
  /** null follows the system language. */
  language: z.enum(LANGUAGES).nullable(),
  /**
   * The Telegram bot's database the app works on, or null for the app's own database.
   * Set only by the main process after the person picks the file in a system dialog.
   */
  databasePath: z.string().nullable(),
  /** A desktop notification for each new card payment, and for money coming in. */
  notifySpending: z.boolean(),
  notifyIncome: z.boolean(),
  /** Starts with the system, straight into the tray. */
  launchAtLogin: z.boolean(),
  /** Closing the window leaves the app in the tray, so cards keep updating and notifications come. */
  keepInTray: z.boolean(),
  /** A typed purchase over what is left for today asks first: buy anyway, think it over, or skip it. */
  impulseCheck: z.boolean(),
});
export type Settings = z.infer<typeof SettingsSchema>;

/** What the page may change; the database is chosen through the setup channels. */
export const SettingsPatchSchema = SettingsSchema.omit({ databasePath: true }).partial().strict();
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  language: null,
  databasePath: null,
  notifySpending: true,
  notifyIncome: true,
  launchAtLogin: false,
  keepInTray: true,
  impulseCheck: true,
};

export const CURRENCIES = ["UAH", "USD", "EUR", "PLN"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CreateBudgetInputSchema = z
  .object({
    /** Typical monthly income in cents. */
    monthlyIncomeCents: z.number().int().positive().max(100_000_000_00),
    payday: z.discriminatedUnion("type", [
      z.object({ type: z.literal("monthly"), day: z.number().int().min(1).max(31) }),
      z.object({ type: z.literal("last_day") }),
    ]),
    currency: z.enum(CURRENCIES),
  })
  .strict();
export type CreateBudgetInput = z.infer<typeof CreateBudgetInputSchema>;

const cents = z.number().int();

export const PAYDAY_SCHEDULES = ["monthly", "last_day", "twice_monthly", "biweekly"] as const;
export const SAVINGS_MODES = ["normal", "moderate", "hardcore", "custom"] as const;
const monthDay = z.number().int().min(1).max(31);

/** When the salary comes, as the bot's schedules describe it. */
export const PaydaySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("monthly"), day: monthDay }),
  z.object({ type: z.literal("last_day") }),
  /** An advance and a salary; `second` 0 is the last day of the month. */
  z.object({ type: z.literal("twice_monthly"), first: monthDay, second: z.number().int().min(0).max(31) }),
  /** Every 14 days from a payday (yyyy-mm-dd). */
  z.object({ type: z.literal("biweekly"), anchor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
]);
export type Payday = z.infer<typeof PaydaySchema>;

/** What the budget is built from; the same choices as the bot's settings. */
export const BudgetSettingsInputSchema = z
  .object({
    monthlyIncomeCents: z.number().int().min(0).max(100_000_000_00),
    /** Put aside every month before the daily limit is worked out. */
    monthlySavingsCents: z.number().int().min(0).max(100_000_000_00),
    payday: PaydaySchema,
    /** "moderate" and "hardcore" keep 15% and 35% of the free money aside; "custom" is a fixed daily limit. */
    savingsMode: z.enum(SAVINGS_MODES),
    customDailyLimitCents: z.number().int().positive().max(100_000_000_00).nullable(),
    timezone: z.string().min(1).max(64),
  })
  .strict()
  .refine((input) => input.savingsMode !== "custom" || input.customDailyLimitCents !== null, {
    message: "A custom daily limit needs an amount.",
  });
export type BudgetSettingsInput = z.infer<typeof BudgetSettingsInputSchema>;

export const BudgetSettingsSchema = z.object({
  monthlyIncomeCents: cents,
  monthlySavingsCents: cents,
  payday: PaydaySchema,
  savingsMode: z.enum(SAVINGS_MODES),
  customDailyLimitCents: cents.nullable(),
  timezone: z.string(),
  currency: z.string(),
  /** "balance": the limit follows the card balance; the typed income is then only a fallback. */
  mode: z.enum(["income", "balance"]),
  nextPayday: z.string(),
  /** Salaries recognised on the cards, which set the payday when cards are linked. */
  salaries: z.array(z.object({ label: z.string(), typicalDay: z.number().int(), expected: cents, next: z.string() })),
});
export type BudgetSettings = z.infer<typeof BudgetSettingsSchema>;

export const AppInfoSchema = z.object({
  name: z.string(),
  version: z.string(),
  electron: z.string(),
  platform: z.string(),
  systemLanguages: z.array(z.string()),
  /** Started with BUBLIK_DEMO=1: the data is made up and lives only in memory. */
  demo: z.boolean(),
});
export type AppInfo = z.infer<typeof AppInfoSchema>;

export const UpdateStateSchema = z.object({
  /** "unavailable": a build that cannot update itself (development, demo, macOS without signing). */
  status: z.enum(["unavailable", "idle", "checking", "upToDate", "downloading", "ready", "failed"]),
  /** The new version, while it downloads and once it is ready. */
  version: z.string().nullable(),
  percent: z.number().nullable(),
  checkedAt: z.string().nullable(),
});
export type UpdateState = z.infer<typeof UpdateStateSchema>;

export const RecentOperationSchema = z.object({
  id: z.number().int(),
  date: z.string(),
  title: z.string(),
  category: z.string(),
  categoryTitle: z.string(),
  icon: z.string(),
  /** What the operation counts as spending (0 for transfers, income and savings). */
  spending: cents,
  amount: cents,
  direction: z.enum(["in", "out"]),
});
export type RecentOperation = z.infer<typeof RecentOperationSchema>;

export const PendingPurchaseSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  amount: cents,
  category: z.string(),
  categoryTitle: z.string(),
  date: z.string(),
  /** When the time to think it over ends; the app reminds then. */
  decideAt: z.string(),
});
export type PendingPurchase = z.infer<typeof PendingPurchaseSchema>;

export const BudgetSummarySchema = z.object({
  currency: z.string(),
  mode: z.enum(["income", "balance"]),
  today: z.object({ limit: cents, spent: cents, remaining: cents }),
  payday: z.object({ date: z.string(), days: z.number().int() }),
  week: z.object({ spent: cents, limit: cents }),
  period: z.object({ spent: cents, free: cents, remaining: cents, shortfall: cents }),
  bank: z
    .object({
      /** Own money on the counted cards: what they hold minus their credit limits. */
      onCards: cents,
      /** What the counted cards hold, credit limits included. */
      onCardsTotal: cents,
      creditLimit: cents,
      reservedBills: cents,
      savingsReserve: cents,
      updatedAt: z.string().nullable(),
    })
    .nullable(),
  saved: cents,
  streak: z.number().int(),
  recent: z.array(RecentOperationSchema),
  /** Purchases put off to think over, oldest first. */
  pending: z.array(PendingPurchaseSchema),
});
export type BudgetSummary = z.infer<typeof BudgetSummarySchema>;

/** A Monobank personal token: letters, digits, "-" and "_" (about 44 characters). */
export const MonobankTokenSchema = z
  .string()
  .trim()
  .regex(/^[\w-]{20,200}$/);

export const BankAccountSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** Last four digits of the card, when it has one (jars have none). */
  last4: z.string().nullable(),
  /** ISO 4217 letters ("UAH"); the numeric code when it is not a known one. */
  currency: z.string(),
  /** Money of the account itself, without the credit limit; null until Monobank reports it. */
  balance: cents.nullable(),
  creditLimit: cents,
  isJar: z.boolean(),
  /** Untracked accounts (a business or a currency account) do not count in the budget. */
  isTracked: z.boolean(),
  updatedAt: z.string().nullable(),
  /** Whose card it is: its operations are that household member's spending. */
  memberId: z.string().nullable(),
});
export type BankAccount = z.infer<typeof BankAccountSchema>;

export const BankStateSchema = z.object({
  accounts: z.array(BankAccountSchema),
  /** The bot's database is open: cards linked here show up in the bot too. */
  sharedWithBot: z.boolean(),
  /** The bot is running and syncs the cards itself, so "sync now" is left to it. */
  syncedByBot: z.boolean(),
});

export const SetAccountTrackedInputSchema = z.object({ id: z.number().int().positive(), tracked: z.boolean() });
/** A card and all its operations move to another household member. */
export const SetAccountOwnerInputSchema = z
  .object({ id: z.number().int().positive(), memberId: z.string().min(1).max(64) })
  .strict();
export const ConnectMonobankInputSchema = z
  .object({
    token: MonobankTokenSchema,
    /** Whose cards these are, in a shared budget; the owner when left out. */
    memberId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type ConnectMonobankInput = z.input<typeof ConnectMonobankInputSchema>;
export type BankState = z.infer<typeof BankStateSchema>;

export const OPERATION_FILTERS = ["all", "spending", "income", "other"] as const;
export const SETTABLE_OPERATION_KINDS = ["expense", "income", "transfer", "savings"] as const;

export const OperationSchema = z.object({
  id: z.number().int(),
  date: z.string(),
  title: z.string(),
  category: z.string(),
  categoryTitle: z.string(),
  kind: z.enum(["expense", "refund", "income", "transfer", "savings", "cash_withdrawal"]),
  direction: z.enum(["in", "out"]),
  amount: cents,
  /** What it counts as spending (0 for transfers, income and savings; negative for a refund). */
  spending: cents,
  /** Monobank operations come from the bank; deleting one keeps the bank from bringing it back. */
  fromBank: z.boolean(),
  card: z.string().nullable(),
  isHold: z.boolean(),
  /** The monthly bill this payment covers; it then does not count against the daily limit. */
  billId: z.number().int().nullable(),
  /** Money from an employer: the budget learns from it when the next salary comes. */
  isSalary: z.boolean(),
  /** Who paid, when the budget is shared; a null name is the owner who has not given one. */
  member: z.object({ id: z.string(), name: z.string().nullable(), owner: z.boolean() }).nullable(),
});
export type Operation = z.infer<typeof OperationSchema>;

export const OperationListInputSchema = z
  .object({
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(40),
    filter: z.enum(OPERATION_FILTERS).default("all"),
    query: z.string().trim().max(100).default(""),
    /** Only what this household member paid. */
    memberId: z.string().max(64).nullable().default(null),
  })
  .strict();
export type OperationListInput = z.input<typeof OperationListInputSchema>;

export const OperationPageSchema = z.object({
  items: z.array(OperationSchema),
  hasMore: z.boolean(),
  /** Categories a person can pick, with titles in the UI language, in the bot's order. */
  categories: z.array(z.object({ key: z.string(), title: z.string() })),
  /** Bills a card payment can be linked to (credit limits have no payments of their own). */
  bills: z.array(z.object({ id: z.number().int(), name: z.string() })),
});
export type OperationPage = z.infer<typeof OperationPageSchema>;

/** "buy": record it anyway; "wait": think it over first; "skip": do not buy, and count it as kept. */
export const IMPULSE_DECISIONS = ["buy", "wait", "skip"] as const;
export type ImpulseDecision = (typeof IMPULSE_DECISIONS)[number];

/** What a purchase over today's limit does to the days until payday. */
export const ImpulseCheckSchema = z.object({
  amount: cents,
  remainingToday: cents,
  /** How much it goes over what is left for today. */
  over: cents,
  /** The daily limit for the rest of the days if it is bought, and how much less that is. */
  newDaily: cents,
  dailyCut: cents,
  days: z.number().int(),
});
export type ImpulseCheck = z.infer<typeof ImpulseCheckSchema>;

export const AddOperationInputSchema = z
  .object({
    amountCents: z.number().int().positive().max(100_000_000_00),
    title: z.string().trim().min(1).max(100),
    category: z.string().max(40),
    /** Money received outside the cards instead of a purchase; the category is then ignored. */
    income: z.boolean().default(false),
    /** Record it even though a card payment with the same amount was just made. */
    force: z.boolean().default(false),
    /** What to do with a purchase over today's limit, once the person has seen the check. */
    impulse: z.enum(IMPULSE_DECISIONS).optional(),
    /** Who paid, in a shared budget; the owner when left out. */
    memberId: z.string().max(64).optional(),
  })
  .strict();
export type AddOperationInput = z.input<typeof AddOperationInputSchema>;

export const AddOperationResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("added"), operation: OperationSchema }),
  /** A card payment with this amount in the last two hours: probably the same purchase. */
  z.object({ status: z.literal("duplicate"), duplicate: OperationSchema }),
  /** Over what is left for today: nothing is recorded until the person decides. */
  z.object({ status: z.literal("overLimit"), check: ImpulseCheckSchema }),
  /** Put off to think over, or not bought at all. */
  z.object({ status: z.literal("waiting"), purchase: PendingPurchaseSchema }),
  z.object({ status: z.literal("skipped"), amount: cents }),
]);
export type AddOperationResult = z.infer<typeof AddOperationResultSchema>;

export const UpdateOperationInputSchema = z
  .object({
    id: z.number().int().positive(),
    category: z.string().max(40).optional(),
    kind: z.enum(SETTABLE_OPERATION_KINDS).optional(),
    /** Link a card payment to a bill, or null for "not a bill". */
    billId: z.number().int().positive().nullable().optional(),
    /** Money coming in from the card: a salary (every payment from this payer) or not. */
    isSalary: z.boolean().optional(),
    /** Who paid, in a shared budget (a partner paying with a shared card, say). */
    memberId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type UpdateOperationInput = z.input<typeof UpdateOperationInputSchema>;

export const UpdateOperationResultSchema = z.object({
  operation: OperationSchema,
  /** Operations changed along with this one (the merchant's others, for a new category). */
  affected: z.number().int(),
  /** After linking to a bill: whether it became a variable one, and how many earlier payments joined. */
  link: z.object({ becameVariable: z.boolean(), alsoLinked: z.number().int() }).nullable(),
});
export type UpdateOperationResult = z.infer<typeof UpdateOperationResultSchema>;

/** Presets in the order the period menu shows them (the core's REPORT_PRESETS). */
export const ANALYTICS_PERIODS = ["current", "previous", "thisMonth", "lastMonth", "last3Months", "thisYear"] as const;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** A preset, or two local days (yyyy-mm-dd), both included. */
export const AnalyticsRangeSchema = z.union([
  z.enum(ANALYTICS_PERIODS),
  z
    .object({ from: day, to: day })
    .strict()
    .refine((r) => r.from <= r.to, "from after to"),
]);
export type AnalyticsRange = z.infer<typeof AnalyticsRangeSchema>;

/** Where the money went in a pay period, and how that compares with the period before. */
export const AnalyticsSchema = z.object({
  period: z.union([z.enum(ANALYTICS_PERIODS), z.literal("custom")]),
  from: z.string(),
  to: z.string(),
  /** "month" for long stretches: `daily` then has one entry per month (yyyy-mm). */
  step: z.enum(["day", "month"]),
  total: cents,
  previousTotal: cents,
  /** The stretch it is compared with (`previousTotal`, each category's `previous`). */
  before: z.object({ from: z.string(), to: z.string() }),
  categories: z.array(
    z.object({
      category: z.string(),
      title: z.string(),
      amount: cents,
      /** Whole percent of the period's spending. */
      share: z.number().int(),
      count: z.number().int(),
      previous: cents,
      /** Its limit for the period between paydays; only the current period shows it. */
      limit: cents.nullable(),
    })
  ),
  /** Everyday spending per local day (yyyy-mm-dd); bills are left out, as in the daily limit. */
  daily: z.array(z.object({ date: z.string(), amount: cents })),
  /** Today's daily limit, for the current period only. */
  dailyLimit: cents.nullable(),
  topMerchants: z.array(z.object({ title: z.string(), amount: cents, count: z.number().int() })),
  /** Who spent what; one entry per household member, the owner first. */
  members: z.array(z.object({ id: z.string(), name: z.string().nullable(), owner: z.boolean(), amount: cents })),
  savedByDeclining: cents,
});
export type Analytics = z.infer<typeof AnalyticsSchema>;

export const CategoryReportInputSchema = z
  .object({ category: z.string().max(40), range: AnalyticsRangeSchema })
  .strict();
export type CategoryReportInput = z.infer<typeof CategoryReportInputSchema>;

export const CategoryReportSchema = z.object({
  category: z.string(),
  title: z.string(),
  from: z.string(),
  to: z.string(),
  amount: cents,
  previous: cents,
  /** The stretch `previous` covers. */
  before: z.object({ from: z.string(), to: z.string() }),
  share: z.number().int(),
  limit: cents.nullable(),
  /** Where the current period ends up at this pace; null for other stretches. */
  projected: cents.nullable(),
  /** The last periods between paydays, oldest first. */
  history: z.array(z.object({ from: z.string(), to: z.string(), amount: cents })),
  merchants: z.array(z.object({ title: z.string(), amount: cents, count: z.number().int() })),
  operations: z.array(OperationSchema),
  /** Whether a limit can be set here (not for bills or cash). */
  limitable: z.boolean(),
});
export type CategoryReport = z.infer<typeof CategoryReportSchema>;

/** Every category a limit can be set on, with this period's spending. */
export const CategoryLimitsSchema = z.array(
  z.object({ category: z.string(), title: z.string(), spent: cents, limit: cents.nullable() })
);
export type CategoryLimits = z.infer<typeof CategoryLimitsSchema>;

export const SetCategoryLimitInputSchema = z
  .object({ category: z.string().max(40), amountCents: z.number().int().min(0).max(100_000_000_00).nullable() })
  .strict();

export const BILL_CATEGORIES = ["housing", "utilities", "sub", "debt"] as const;

export const BillSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  category: z.enum(BILL_CATEGORIES),
  /** This month's expected amount; for a variable bill, the average of recent months. */
  amount: cents,
  /** The amount typed when the bill was added. */
  typedAmount: cents,
  variable: z.boolean(),
  paidAmount: cents,
  /** Merchants the budget has learned to link to this bill. */
  learnedMerchants: z.number().int(),
  dueDay: z.number().int().nullable(),
  /** "credit_limit" is a used card limit: it shows in the card balance and has no monthly payment. */
  source: z.enum(["manual", "credit_limit", "installment", "external_bank"]),
  /** null for a credit limit. */
  paidThisMonth: z.boolean().nullable(),
  overdue: z.boolean(),
  nextDate: z.string(),
  totalBalance: cents.nullable(),
});
export type Bill = z.infer<typeof BillSchema>;

export const GoalSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  target: cents,
  current: cents,
  /** A Monobank jar the goal follows: its balance is the goal's progress. */
  jar: z.string().nullable(),
  jarId: z.number().int().nullable(),
});
export type Goal = z.infer<typeof GoalSchema>;

export const PlansSchema = z.object({
  /** Soonest first. */
  bills: z.array(BillSchema),
  goals: z.array(GoalSchema),
  jars: z.array(z.object({ id: z.number().int(), name: z.string(), balance: cents, currency: z.string() })),
});
export type Plans = z.infer<typeof PlansSchema>;

/** "snowball": the smallest debt first, for quick wins; "avalanche": the largest first. */
export const DEBT_STRATEGIES = ["snowball", "avalanche"] as const;
export type DebtStrategy = (typeof DEBT_STRATEGIES)[number];

export const DebtPlanSchema = z.object({
  strategy: z.enum(DEBT_STRATEGIES),
  /** In the order to pay them off. */
  debts: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      monthly: cents,
      /** What is left to pay, when it is known. */
      balance: cents.nullable(),
      monthsLeft: z.number().int().nullable(),
      paidOffBy: z.string().nullable(),
      /** A used card limit: it sits in the card balance and has no fixed payment. */
      creditLimit: z.boolean(),
    })
  ),
  totalMonthly: cents,
  totalBalance: cents,
  /** Each debt paid off frees its payment: how much more the daily limit gets after it. */
  steps: z.array(z.object({ name: z.string(), freedMonthly: cents, dailyBoost: cents })),
  freeDaily: cents,
  freePercent: z.number(),
});
export type DebtPlan = z.infer<typeof DebtPlanSchema>;

export const DebtCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  card: z.string().nullable(),
  monthly: cents,
  balance: cents.nullable(),
  dueDay: z.number().int(),
  /** Already among the debts. */
  added: z.boolean(),
});
export type DebtCandidate = z.infer<typeof DebtCandidateSchema>;

const amountCents = z.number().int().positive().max(100_000_000_00);
const name = z.string().trim().min(1).max(60);

/** Which of the partner's card payments a member hears about in Telegram. */
export const PARTNER_ALERTS = ["all", "large", "off"] as const;
export type PartnerAlerts = (typeof PARTNER_ALERTS)[number];

export const FamilyMemberSchema = z.object({
  id: z.string(),
  /** null for the owner until they give a name. */
  name: z.string().nullable(),
  owner: z.boolean(),
  /** Added by name in the app, without a Telegram account. */
  local: z.boolean(),
  alerts: z.enum(PARTNER_ALERTS),
  /** Spent this period between paydays, bills left out. */
  spent: cents,
  count: z.number().int(),
  /** What they may spend this period; null when there is no limit. */
  limit: cents.nullable(),
  /** Their linked cards. */
  cards: z.array(z.string()),
});
export type FamilyMember = z.infer<typeof FamilyMemberSchema>;

export const FamilySchema = z.object({
  /** Partners join by an invite to the Telegram bot, so only the bot's database can invite. */
  botDatabase: z.boolean(),
  /** The period between paydays the spending is for. */
  from: z.string(),
  to: z.string(),
  total: cents,
  members: z.array(FamilyMemberSchema),
});
export type Family = z.infer<typeof FamilySchema>;

export const InviteSchema = z.object({
  code: z.string(),
  /** What the partner sends to the bot. */
  command: z.string(),
  expiresAt: z.string(),
});
export type Invite = z.infer<typeof InviteSchema>;

const memberId = z.string().min(1).max(64);
const memberName = z.string().trim().min(1).max(40);
export const RenameMemberInputSchema = z.object({ id: memberId, name: memberName }).strict();
export const SetMemberLimitInputSchema = z
  .object({ id: memberId, amountCents: z.number().int().min(0).max(100_000_000_00).nullable() })
  .strict();
export const SetMemberAlertsInputSchema = z.object({ id: memberId, alerts: z.enum(PARTNER_ALERTS) }).strict();
export const AddMemberInputSchema = memberName;
export const MemberIdSchema = memberId;

export const AddBillInputSchema = z
  .object({
    name,
    amountCents,
    category: z.enum(BILL_CATEGORIES),
    dueDay: z.number().int().min(1).max(31),
  })
  .strict();
export type AddBillInput = z.input<typeof AddBillInputSchema>;

export const UpdateBillInputSchema = z
  .object({
    id: z.number().int().positive(),
    variable: z.boolean().optional(),
    dueDay: z.number().int().min(1).max(31).optional(),
  })
  .strict();
export type UpdateBillInput = z.input<typeof UpdateBillInputSchema>;

export const AddGoalInputSchema = z
  .object({ name, targetCents: amountCents, jarId: z.number().int().positive().nullable().default(null) })
  .strict();
export type AddGoalInput = z.input<typeof AddGoalInputSchema>;

export const UpdateGoalInputSchema = z
  .object({
    id: z.number().int().positive(),
    /** null unlinks the jar. */
    jarId: z.number().int().positive().nullable().optional(),
    depositCents: amountCents.optional(),
  })
  .strict();
export type UpdateGoalInput = z.input<typeof UpdateGoalInputSchema>;

/** Copies of the data: the daily ones in the app's folder, and whether restoring is possible now. */
export const BackupStateSchema = z.object({
  /** Whether the app makes the daily copies (not with demo data). */
  automatic: z.boolean(),
  /** Only the app's own database is restored; the bot's file is the bot's. */
  canRestore: z.boolean(),
  kept: z.number().int(),
  count: z.number().int(),
  latest: z.object({ savedAt: z.string(), bytes: z.number().int() }).nullable(),
});
export type BackupState = z.infer<typeof BackupStateSchema>;

/** A file picked for restoring, described so the person can tell it is the right one. */
export const BackupFileSchema = z.object({
  name: z.string(),
  changedAt: z.string(),
  budgets: z.number().int(),
  operations: z.number().int(),
  lastOperation: z.string().nullable(),
  cards: z.number().int(),
  /** Cards whose bank token this computer cannot read: they need the token again. */
  cardsToReconnect: z.number().int(),
});
export type BackupFile = z.infer<typeof BackupFileSchema>;
