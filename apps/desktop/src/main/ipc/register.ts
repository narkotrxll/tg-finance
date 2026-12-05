/**
 * Registers every invoke channel of the IPC contract.
 *
 * For each call: (1) the sender must be our own top-level page, (2) the payload is parsed
 * with the channel's Zod schema, (3) the handler runs, (4) the result is wrapped as
 * `{ ok, data }` / `{ ok: false, error: { code, message } }` so error codes survive IPC.
 */
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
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
import { buildAnalytics, buildCategoryReport, getCategoryLimits, setCategoryLimit } from "../analytics";
import {
  backupState,
  copyName,
  inspectBackup,
  prepareRestore,
  replaceDatabase,
  saveCopy,
  writeSafetyCopy,
} from "../backup";
import {
  bankState,
  connectMonobank,
  removeBankAccount,
  setAccountOwner,
  setAccountTracked,
  syncNow,
  type BankContext,
} from "../bank";
import { buildBudgetSummary } from "../budget";
import type { BudgetStore } from "../budget-store";
import { decidePurchase } from "../impulse";
import { addOperation, deleteOperation, listOperations, updateOperation } from "../operations";
import { addBill, addGoal, deleteBill, deleteGoal, getPlans, markBillPaid, updateBill, updateGoal } from "../plans";
import type { SettingsStore } from "../settings";
import { assertBotDatabase, createBudget } from "../setup";
import { getBudgetSettings, saveBudgetSettings } from "../budget-settings";
import { addCredits, debtPlan, findCredits, setDebtBalance } from "../debts";
import {
  addMember,
  createInvite,
  getFamily,
  removeMember,
  renameMember,
  setMemberAlerts,
  setMemberLimit,
} from "../family";
import type { Updater } from "../updater";
import { isTrustedSender } from "./security";

export interface IpcDependencies {
  store: BudgetStore;
  /** The open database's cards and the scheduler that syncs them. */
  bank: () => BankContext;
  settings: SettingsStore;
  getWindow: () => BrowserWindow | null;
  /** Opens the database the settings point at (the bot's file or the app's own). */
  reopenDatabase: () => void;
  /** Stops the bank sync and closes the database, before a restore puts another file in its place. */
  closeDatabase: () => void;
  /** The folder of daily copies, and the app's own database file that a restore replaces. */
  backups: { folder: string; ownDatabase: string };
  /** The language the UI shows now (the setting, or the system language). */
  language: () => Language;
  demo: boolean;
  updater: Updater;
  broadcast: Broadcast;
  onSettingsChanged: () => void;
}

type ParsedInput<C extends InvokeChannel> = z.output<(typeof invokeContract)[C]["input"]>;
type Handler<C extends InvokeChannel> = (input: ParsedInput<C>) => Promise<InvokeOutput<C>> | InvokeOutput<C>;

export function registerIpc(deps: IpcDependencies): void {
  const { store, settings } = deps;
  /** The file picked by `backup:pick`, waiting for the person to confirm. */
  let pickedBackup: string | null = null;
  let savedCopy: string | null = null;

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
  handle("update:state", () => deps.updater.current);
  handle("update:check", () => deps.updater.check());
  handle("update:install", () => {
    deps.updater.install();
    return { ok: true as const };
  });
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

  handle("budget:settings", () => getBudgetSettings(store.finance));
  handle("budget:saveSettings", async (input) => {
    await saveBudgetSettings(store.finance, input);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("budget:summary", () => buildBudgetSummary(store.finance, deps.language()));

  handle("setup:createBudget", async (input) => {
    await createBudget(store, input, deps.language());
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("setup:connectBotDatabase", async () => {
    if (deps.demo) throw new AppException("demoMode", "Demo data cannot be replaced.");
    const filePath = await pickDatabaseFile();
    if (filePath === null) return { connected: false };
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
    const result = await addOperation(store.finance, input, deps.language(), settings.get().impulseCheck);
    if (result.status !== "duplicate" && result.status !== "overLimit") deps.broadcast("budget:changed", undefined);
    return result;
  });
  handle("operations:decide", async ({ id, decision }) => {
    await decidePurchase(store.finance, id, decision);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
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

  handle("analytics:report", (range) => buildAnalytics(store.finance, range, deps.language()));
  handle("analytics:category", ({ category, range }) =>
    buildCategoryReport(store.finance, category, range, deps.language())
  );
  handle("analytics:limits", () => getCategoryLimits(store.finance, deps.language()));
  handle("analytics:setLimit", async ({ category, amountCents }) => {
    await setCategoryLimit(store.finance, category, amountCents);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });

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

  const restoreAllowed = () => !deps.demo && settings.get().databasePath === null;
  handle("backup:state", () =>
    backupState(deps.backups.folder, { automatic: !deps.demo, canRestore: restoreAllowed() })
  );
  // Saving works in demo mode too: a file of made-up data is handy for trying a restore.
  handle("backup:save", async () => {
    const window = deps.getWindow();
    const options = {
      defaultPath: join(app.getPath("documents"), copyName(new Date())),
      filters: [{ name: deps.language() === "en" ? "Bublik" : "Бублик", extensions: ["db"] }],
    };
    const result = window ? await dialog.showSaveDialog(window, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { saved: false, name: null };
    await saveCopy(store, result.filePath);
    savedCopy = result.filePath;
    return { saved: true, name: basename(result.filePath) };
  });
  handle("debts:plan", (strategy) => debtPlan(store.finance, strategy));
  handle("debts:setBalance", async ({ id, balanceCents }) => {
    await setDebtBalance(store.finance, id, balanceCents);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("debts:find", () => findCredits(store.finance));
  handle("debts:add", async (ids) => {
    const added = await addCredits(store.finance, ids);
    if (added > 0) deps.broadcast("budget:changed", undefined);
    return { added };
  });

  // Demo data plays the bot's database, so the invite can be tried.
  const botDatabase = () => deps.demo || settings.get().databasePath !== null;
  handle("family:get", () => getFamily(store.finance, botDatabase()));
  handle("family:addMember", async (name) => {
    const id = await addMember(store.finance, name);
    deps.broadcast("budget:changed", undefined);
    return { id };
  });
  handle("family:rename", (input) => changed(renameMember(store.finance, input.id, input.name)));
  handle("family:setLimit", (input) => changed(setMemberLimit(store.finance, input.id, input.amountCents)));
  handle("family:setAlerts", (input) => changed(setMemberAlerts(store.finance, input.id, input.alerts)));
  handle("family:remove", (id) => changed(removeMember(store.finance, id)));
  handle("family:invite", () => createInvite(store.finance, botDatabase()));

  handle("backup:reveal", async (which) => {
    if (which === "saved" && savedCopy !== null) {
      shell.showItemInFolder(savedCopy);
    } else {
      mkdirSync(deps.backups.folder, { recursive: true });
      const failure = await shell.openPath(deps.backups.folder);
      if (failure) throw new AppException("internalError", failure);
    }
    return { ok: true as const };
  });
  handle("backup:pick", async () => {
    if (!restoreAllowed()) throw restoreRefused();
    const filePath = await pickDatabaseFile(deps.backups.folder);
    if (filePath === null) return null;
    const info = inspectBackup(filePath);
    pickedBackup = filePath;
    return info;
  });
  handle("backup:restore", async () => {
    if (!restoreAllowed()) throw restoreRefused();
    if (pickedBackup === null) throw new AppException("notFound", "No file was picked.");
    const source = pickedBackup;
    const work = `${deps.backups.ownDatabase}.restore`;
    await prepareRestore(source, work);
    await writeSafetyCopy(store, deps.backups.folder);
    deps.closeDatabase();
    try {
      replaceDatabase(work, deps.backups.ownDatabase);
    } finally {
      // Whether or not the file was swapped, the app keeps working on its own database.
      deps.reopenDatabase();
    }
    pickedBackup = null;
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });

  handle("bank:state", () => bankState(deps.bank()));
  handle("bank:connectMonobank", async ({ token, memberId }) => {
    if (deps.demo) throw new AppException("demoMode", "Demo data has no real cards.");
    const linked = await connectMonobank(deps.bank(), token, deps.language(), memberId);
    deps.broadcast("budget:changed", undefined);
    return { linked };
  });
  handle("bank:removeAccount", async (id) => {
    await removeBankAccount(deps.bank(), id);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("bank:setTracked", async ({ id, tracked }) => {
    await setAccountTracked(deps.bank(), id, tracked);
    deps.broadcast("budget:changed", undefined);
    return { ok: true as const };
  });
  handle("bank:setOwner", async ({ id, memberId }) => {
    const moved = await setAccountOwner(deps.bank(), id, memberId);
    deps.broadcast("budget:changed", undefined);
    return { moved };
  });
  handle("bank:syncNow", async () => {
    const result = await syncNow(deps.bank());
    if (result.imported > 0) deps.broadcast("budget:changed", undefined);
    return result;
  });

  /** A database file picked in the system dialog, or null when it was cancelled. */
  async function pickDatabaseFile(defaultPath?: string): Promise<string | null> {
    const window = deps.getWindow();
    const options = {
      defaultPath,
      properties: ["openFile" as const],
      filters: [{ name: "SQLite", extensions: ["db", "sqlite", "sqlite3"] }],
    };
    const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
    const filePath = result.filePaths[0];
    return result.canceled || filePath === undefined ? null : filePath;
  }

  function restoreRefused(): AppException {
    return deps.demo
      ? new AppException("demoMode", "Demo data cannot be replaced.")
      : new AppException("restoreBotDatabase", "Disconnect the bot's database before restoring.");
  }
}

export type Broadcast = <E extends EventChannel>(event: E, payload: EventPayload<E>) => void;

/** Sends an event to the renderer (if the window exists). */
export function createBroadcaster(getWindow: () => BrowserWindow | null): Broadcast {
  return (event, payload) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(event, payload);
  };
}
