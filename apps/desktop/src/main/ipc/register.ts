/**
 * Registers every invoke channel of the IPC contract.
 *
 * For each call: (1) the sender must be our own top-level page, (2) the payload is parsed
 * with the channel's Zod schema, (3) the handler runs, (4) the result is wrapped as
 * `{ ok, data }` / `{ ok: false, error: { code, message } }` so error codes survive IPC.
 */
import { app, dialog, ipcMain, shell, type BrowserWindow } from "electron";
import type { z } from "zod";
import type { Language } from "@shared/domain";
import { AppException, toAppError } from "@shared/errors";
import {
  EXTERNAL_LINKS,
  invokeContract,
  type EventChannel,
  type EventPayload,
  type InvokeChannel,
  type InvokeOutput,
  type IpcResult,
} from "@shared/ipc-contract";
import { buildAnalytics } from "../analytics";
import { bankState, connectMonobank, removeBankAccount, syncNow, type BankContext } from "../bank";
import { buildBudgetSummary } from "../budget";
import type { BudgetStore } from "../budget-store";
import { addOperation, deleteOperation, listOperations, updateOperation } from "../operations";
import { addBill, addGoal, deleteBill, deleteGoal, getPlans, markBillPaid, updateBill, updateGoal } from "../plans";
import type { SettingsStore } from "../settings";
import { assertBotDatabase, createBudget } from "../setup";
import { isTrustedSender } from "./security";

export interface IpcDependencies {
  store: BudgetStore;
  /** The open database's cards and the scheduler that syncs them. */
  bank: () => BankContext;
  settings: SettingsStore;
  getWindow: () => BrowserWindow | null;
  /** Opens the database the settings point at (the bot's file or the app's own). */
  reopenDatabase: () => void;
  /** The language the UI shows now (the setting, or the system language). */
  language: () => Language;
  demo: boolean;
  broadcast: Broadcast;
  onSettingsChanged: () => void;
}

type ParsedInput<C extends InvokeChannel> = z.output<(typeof invokeContract)[C]["input"]>;
type Handler<C extends InvokeChannel> = (input: ParsedInput<C>) => Promise<InvokeOutput<C>> | InvokeOutput<C>;

export function registerIpc(deps: IpcDependencies): void {
  const { store, settings } = deps;

  function handle<C extends InvokeChannel>(channel: C, handler: Handler<C>): void {
    ipcMain.handle(channel, async (event, raw: unknown): Promise<IpcResult<InvokeOutput<C>>> => {
      if (!isTrustedSender(event.senderFrame)) {
        console.warn(`Rejected IPC "${channel}" from an untrusted frame`);
        return { ok: false, error: { code: "forbidden", message: "Untrusted sender" } };
      }
      try {
        const input = invokeContract[channel].input.parse(raw) as ParsedInput<C>;
        return { ok: true, data: await handler(input) };
      } catch (error) {
        const appError = toAppError(error);
        if (appError.code === "internalError" || appError.code === "invalidInput") {
          console.error(`IPC ${channel} failed: ${appError.message}`);
        }
        return { ok: false, error: appError };
      }
    });
  }

  handle("app:getInfo", () => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
    systemLanguages: app.getPreferredSystemLanguages(),
    demo: deps.demo,
  }));
  handle("app:openExternal", async (link) => {
    await shell.openExternal(EXTERNAL_LINKS[link]);
    return { ok: true as const };
  });

  handle("settings:get", () => settings.get());
  handle("settings:update", async (patch) => {
    const updated = await settings.update(patch);
    deps.broadcast("settings:changed", updated);
    deps.onSettingsChanged();
    return updated;
  });

  handle("budget:summary", () => buildBudgetSummary(store.finance, deps.language()));

  handle("setup:createBudget", async (input) => {
    await createBudget(store, input, deps.language());
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("setup:connectBotDatabase", async () => {
    if (deps.demo) throw new AppException("demoMode", "Demo data cannot be replaced.");
    const window = deps.getWindow();
    const options = {
      properties: ["openFile" as const],
      filters: [{ name: "SQLite", extensions: ["db", "sqlite", "sqlite3"] }],
    };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    const filePath = result.filePaths[0];
    if (result.canceled || filePath === undefined) return { connected: false };
    assertBotDatabase(filePath);
    const previous = settings.get().databasePath;
    await settings.update({ databasePath: filePath });
    try {
      deps.reopenDatabase();
    } catch (error) {
      // The file passed the check but could not be opened (locked, read-only): stay where we were.
      await settings.update({ databasePath: previous });
      deps.reopenDatabase();
      throw error;
    }
    deps.broadcast("settings:changed", settings.get());
    deps.broadcast("budget:changed", undefined);
    return { connected: true };
  });
  handle("setup:disconnectBotDatabase", async () => {
    await settings.update({ databasePath: null });
    deps.reopenDatabase();
    deps.broadcast("settings:changed", settings.get());
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });

  handle("operations:list", (input) => listOperations(store.finance, input, deps.language()));
  handle("operations:add", async (input) => {
    const result = await addOperation(store.finance, input, deps.language());
    if (result.status === "added") deps.broadcast("budget:changed", undefined);
    return result;
  });
  handle("operations:update", async (input) => {
    const result = await updateOperation(store.finance, input, deps.language());
    deps.broadcast("budget:changed", undefined);
    return result;
  });
  handle("operations:delete", async (id) => {
    await deleteOperation(store.finance, id);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });

  handle("analytics:report", (period) => buildAnalytics(store.finance, period, deps.language()));

  handle("plans:get", () => getPlans(store.finance));
  /** Bills and goals change what the budget reserves, so every change refreshes the summary too. */
  const changed = async (action: Promise<void>) => {
    await action;
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  };
  handle("plans:addBill", (input) => changed(addBill(store.finance, input)));
  handle("plans:updateBill", (input) => changed(updateBill(store.finance, input)));
  handle("plans:markBillPaid", (id) => changed(markBillPaid(store.finance, id)));
  handle("plans:deleteBill", (id) => changed(deleteBill(store.finance, id)));
  handle("plans:addGoal", (input) => changed(addGoal(store.finance, input)));
  handle("plans:updateGoal", (input) => changed(updateGoal(store.finance, input)));
  handle("plans:deleteGoal", (id) => changed(deleteGoal(store.finance, id)));

  handle("bank:state", () => bankState(deps.bank()));
  handle("bank:connectMonobank", async (token) => {
    if (deps.demo) throw new AppException("demoMode", "Demo data has no real cards.");
    const linked = await connectMonobank(deps.bank(), token, deps.language());
    deps.broadcast("budget:changed", undefined);
    return { linked };
  });
  handle("bank:removeAccount", async (id) => {
    await removeBankAccount(deps.bank(), id);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("bank:syncNow", async () => {
    const result = await syncNow(deps.bank());
    if (result.imported > 0) deps.broadcast("budget:changed", undefined);
    return result;
  });
}

export type Broadcast = <E extends EventChannel>(event: E, payload: EventPayload<E>) => void;

/** Sends an event to the renderer (if the window exists). */
export function createBroadcaster(getWindow: () => BrowserWindow | null): Broadcast {
  return (event, payload) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(event, payload);
  };
}
