/**
 * The complete list of messages between the renderer and the main process.
 *
 * - `invoke` channels: request → response. Each declares a Zod schema for its input and
 *   its output. The main process parses the input before running any handler.
 * - `events`: main → renderer notifications.
 *
 * The preload script exposes exactly these channels and nothing else.
 */
import { z } from "zod";
import {
  AddBillInputSchema,
  AddGoalInputSchema,
  AddOperationInputSchema,
  AddOperationResultSchema,
  AnalyticsRangeSchema,
  AnalyticsSchema,
  AppInfoSchema,
  BackupFileSchema,
  BackupStateSchema,
  BankStateSchema,
  BudgetSettingsInputSchema,
  BudgetSettingsSchema,
  BudgetSummarySchema,
  CategoryLimitsSchema,
  CategoryReportInputSchema,
  CategoryReportSchema,
  CreateBudgetInputSchema,
  DEBT_STRATEGIES,
  DebtCandidateSchema,
  DebtPlanSchema,
  AddMemberInputSchema,
  FamilySchema,
  InviteSchema,
  MemberIdSchema,
  RenameMemberInputSchema,
  SetMemberAlertsInputSchema,
  SetMemberLimitInputSchema,
  ConnectMonobankInputSchema,
  SetAccountOwnerInputSchema,
  SetAccountTrackedInputSchema,
  OperationListInputSchema,
  OperationPageSchema,
  PlansSchema,
  SettingsPatchSchema,
  SetCategoryLimitInputSchema,
  SettingsSchema,
  UpdateBillInputSchema,
  UpdateStateSchema,
  UpdateGoalInputSchema,
  UpdateOperationInputSchema,
  UpdateOperationResultSchema,
} from "./domain";

const none = z.undefined();
const ok = z.object({ ok: z.literal(true) });

export const EXTERNAL_LINKS = {
  repository: "https://github.com/narkotrxll/tg-finance",
  issues: "https://github.com/narkotrxll/tg-finance/issues",
  /** Where a Monobank client gets their personal token. */
  monobankApi: "https://api.monobank.ua/",
} as const;
type ExternalLink = keyof typeof EXTERNAL_LINKS;
const externalLinks = Object.keys(EXTERNAL_LINKS) as [ExternalLink, ...ExternalLink[]];

export const invokeContract = {
  "app:getInfo": { input: none, output: AppInfoSchema },
  "app:openExternal": { input: z.enum(externalLinks), output: ok },
  "update:state": { input: none, output: UpdateStateSchema },
  /** Looks for a new version now; one found downloads by itself. */
  "update:check": { input: none, output: UpdateStateSchema },
  /** Restarts into the downloaded version. */
  "update:install": { input: none, output: ok },

  "settings:get": { input: none, output: SettingsSchema },
  "settings:update": { input: SettingsPatchSchema, output: SettingsSchema },

  /** null until a budget is set up. */
  "budget:summary": { input: none, output: BudgetSummarySchema.nullable() },
  /** Income, payday, savings mode and time zone, with the salaries recognised on the cards. */
  "budget:settings": { input: none, output: BudgetSettingsSchema },
  "budget:saveSettings": { input: BudgetSettingsInputSchema, output: ok },

  /** First launch: a new budget in the app's own database. */
  "setup:createBudget": { input: CreateBudgetInputSchema, output: ok },
  /** Work on the Telegram bot's database, picked in a file dialog; false when the dialog is cancelled. */
  "setup:connectBotDatabase": { input: none, output: z.object({ connected: z.boolean() }) },
  /** Back to the app's own database; the bot's file is left untouched. */
  "setup:disconnectBotDatabase": { input: none, output: ok },

  /** Linked cards and jars of the budget. */
  "bank:state": { input: none, output: BankStateSchema },
  /** Links every card and jar of a Monobank client by their personal token. */
  "bank:connectMonobank": { input: ConnectMonobankInputSchema, output: z.object({ linked: z.number().int() }) },
  "bank:removeAccount": { input: z.number().int().positive(), output: ok },
  /** Whether an account counts in the budget. */
  "bank:setTracked": { input: SetAccountTrackedInputSchema, output: ok },
  "bank:setOwner": { input: SetAccountOwnerInputSchema, output: z.object({ moved: z.number().int() }) },
  /** One statement request per token now; null wait when it ran, else seconds until Monobank allows it. */
  "bank:syncNow": {
    input: none,
    output: z.object({ imported: z.number().int(), waitSeconds: z.number().int().nullable() }),
  },

  /** The operations feed, newest first, with paging, a filter and a search by name. */
  "operations:list": { input: OperationListInputSchema, output: OperationPageSchema },
  /** A purchase paid in cash or outside the linked cards. */
  "operations:add": { input: AddOperationInputSchema, output: AddOperationResultSchema },
  /** Buy a purchase that was being thought over, or let it go. */
  "operations:decide": {
    input: z.object({ id: z.number().int().positive(), decision: z.enum(["buy", "skip"]) }),
    output: ok,
  },
  /** A new category or kind; for bank operations the choice is remembered for the merchant. */
  "operations:update": { input: UpdateOperationInputSchema, output: UpdateOperationResultSchema },
  /** Only typed operations; the bank's come back on the next sync. */
  "operations:delete": { input: z.number().int().positive(), output: ok },

  /** null until a budget is set up. */
  "analytics:report": { input: AnalyticsRangeSchema, output: AnalyticsSchema.nullable() },
  /** One category up close: operations, merchants, the last periods; null until a budget is set up. */
  "analytics:category": { input: CategoryReportInputSchema, output: CategoryReportSchema.nullable() },
  /** Limits per category for the period between paydays; they warn and leave the daily limit as is. */
  "analytics:limits": { input: none, output: CategoryLimitsSchema },
  /** null or 0 removes the limit. */
  "analytics:setLimit": { input: SetCategoryLimitInputSchema, output: ok },

  /** Monthly bills and savings goals; null until a budget is set up. */
  "plans:get": { input: none, output: PlansSchema.nullable() },
  "plans:addBill": { input: AddBillInputSchema, output: ok },
  /** Fixed or variable amount, and the day it is due. */
  "plans:updateBill": { input: UpdateBillInputSchema, output: ok },
  /** Paid this month some other way (cash, another bank): the budget stops reserving it. */
  "plans:markBillPaid": { input: z.number().int().positive(), output: ok },
  "plans:deleteBill": { input: z.number().int().positive(), output: ok },
  "plans:addGoal": { input: AddGoalInputSchema, output: ok },
  /** Link or unlink a jar, or put money aside towards the goal. */
  "plans:updateGoal": { input: UpdateGoalInputSchema, output: ok },
  "plans:deleteGoal": { input: z.number().int().positive(), output: ok },
  /** Debts in the order to pay them off; null when there are none. */
  "debts:plan": { input: z.enum(DEBT_STRATEGIES), output: DebtPlanSchema.nullable() },
  "debts:setBalance": {
    input: z.object({ id: z.number().int().positive(), balanceCents: z.number().int().min(0).max(100_000_000_00) }),
    output: ok,
  },
  /** Credits and instalments seen in the card payments of the last month. */
  "debts:find": { input: none, output: z.array(DebtCandidateSchema) },
  "debts:add": { input: z.array(z.string().min(1)).min(1).max(50), output: z.object({ added: z.number().int() }) },

  /** Who shares the budget and what each of them spent this period; null until a budget is set up. */
  "family:get": { input: none, output: FamilySchema.nullable() },
  /** Someone without Telegram, by name: they can be picked as who paid. */
  "family:addMember": { input: AddMemberInputSchema, output: z.object({ id: z.string() }) },
  "family:rename": { input: RenameMemberInputSchema, output: ok },
  /** null or 0 removes the member's own limit. */
  "family:setLimit": { input: SetMemberLimitInputSchema, output: ok },
  /** Which of the partner's card payments a member hears about in Telegram. */
  "family:setAlerts": { input: SetMemberAlertsInputSchema, output: ok },
  "family:remove": { input: MemberIdSchema, output: ok },
  /** An invite for a partner with Telegram; only with the bot's database. */
  "family:invite": { input: none, output: InviteSchema },

  "backup:state": { input: none, output: BackupStateSchema },
  /** A copy of the open database wherever the person saves it; false when the dialog is cancelled. */
  "backup:save": { input: none, output: z.object({ saved: z.boolean(), name: z.string().nullable() }) },
  /** Shows the daily copies, or the copy saved last, in the system file manager. */
  "backup:reveal": { input: z.enum(["daily", "saved"]), output: ok },
  /**
   * Picks a file to restore in a file dialog and describes it (null when cancelled). The main
   * process remembers the file; `backup:restore` then replaces the data with it.
   */
  "backup:pick": { input: none, output: BackupFileSchema.nullable() },
  /** Replaces the app's own database with the picked file, after a safety copy of the current one. */
  "backup:restore": { input: none, output: ok },
} as const;

export const eventContract = {
  "settings:changed": SettingsSchema,
  /** The data behind the budget changed; the renderer asks for a fresh summary. */
  "budget:changed": z.undefined(),
  /** Something picked outside the page (the tray menu, a notification) for the page to do. */
  "ui:command": z.enum(["addExpense", "operations", "today"]),
  "update:changed": UpdateStateSchema,
} as const;

export type InvokeChannel = keyof typeof invokeContract;
export type InvokeInput<C extends InvokeChannel> = z.input<(typeof invokeContract)[C]["input"]>;
export type InvokeOutput<C extends InvokeChannel> = z.output<(typeof invokeContract)[C]["output"]>;

export type EventChannel = keyof typeof eventContract;
export type EventPayload<E extends EventChannel> = z.output<(typeof eventContract)[E]>;

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export const INVOKE_CHANNELS = Object.keys(invokeContract) as InvokeChannel[];
export const EVENT_CHANNELS = Object.keys(eventContract) as EventChannel[];

/** Shape of `window.bublik`, implemented in src/preload/index.ts. */
export interface BublikApi {
  invoke<C extends InvokeChannel>(
    channel: C,
    ...input: InvokeInput<C> extends undefined ? [] : [InvokeInput<C>]
  ): Promise<IpcResult<InvokeOutput<C>>>;
  on<E extends EventChannel>(event: E, listener: (payload: EventPayload<E>) => void): () => void;
}
