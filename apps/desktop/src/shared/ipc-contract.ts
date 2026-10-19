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
  AppInfoSchema,
  BankStateSchema,
  BudgetSummarySchema,
  CreateBudgetInputSchema,
  MonobankTokenSchema,
  SettingsPatchSchema,
  SettingsSchema,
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

  "settings:get": { input: none, output: SettingsSchema },
  "settings:update": { input: SettingsPatchSchema, output: SettingsSchema },

  /** null until a budget is set up. */
  "budget:summary": { input: none, output: BudgetSummarySchema.nullable() },

  /** First launch: a new budget in the app's own database. */
  "setup:createBudget": { input: CreateBudgetInputSchema, output: ok },
  /** Work on the Telegram bot's database, picked in a file dialog; false when the dialog is cancelled. */
  "setup:connectBotDatabase": { input: none, output: z.object({ connected: z.boolean() }) },
  /** Back to the app's own database; the bot's file is left untouched. */
  "setup:disconnectBotDatabase": { input: none, output: ok },

  /** Linked cards and jars of the budget. */
  "bank:state": { input: none, output: BankStateSchema },
  /** Links every card and jar of a Monobank client by their personal token. */
  "bank:connectMonobank": { input: MonobankTokenSchema, output: z.object({ linked: z.number().int() }) },
  "bank:removeAccount": { input: z.number().int().positive(), output: ok },
  /** One statement request per token now; null wait when it ran, else seconds until Monobank allows it. */
  "bank:syncNow": {
    input: none,
    output: z.object({ imported: z.number().int(), waitSeconds: z.number().int().nullable() }),
  },
} as const;

export const eventContract = {
  "settings:changed": SettingsSchema,
  /** The data behind the budget changed; the renderer asks for a fresh summary. */
  "budget:changed": z.undefined(),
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
