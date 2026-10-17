/**
 * Registers every invoke channel of the IPC contract.
 *
 * For each call: (1) the sender must be our own top-level page, (2) the payload is parsed
 * with the channel's Zod schema, (3) the handler runs, (4) the result is wrapped as
 * `{ ok, data }` / `{ ok: false, error: { code, message } }` so error codes survive IPC.
 */
import { app, ipcMain, shell, type BrowserWindow } from "electron";
import type { z } from "zod";
import type { FinanceService } from "@bublik/core/engine/service.js";
import type { Language } from "@shared/domain";
import { toAppError } from "@shared/errors";
import {
  EXTERNAL_LINKS,
  invokeContract,
  type EventChannel,
  type EventPayload,
  type InvokeChannel,
  type InvokeOutput,
  type IpcResult,
} from "@shared/ipc-contract";
import { buildBudgetSummary } from "../budget";
import type { SettingsStore } from "../settings";
import { isTrustedSender } from "./security";

export interface IpcDependencies {
  finance: FinanceService;
  settings: SettingsStore;
  /** The language the UI shows now (the setting, or the system language). */
  language: () => Language;
  demo: boolean;
  broadcast: Broadcast;
  onSettingsChanged: () => void;
}

type ParsedInput<C extends InvokeChannel> = z.output<(typeof invokeContract)[C]["input"]>;
type Handler<C extends InvokeChannel> = (input: ParsedInput<C>) => Promise<InvokeOutput<C>> | InvokeOutput<C>;

export function registerIpc(deps: IpcDependencies): void {
  const { finance, settings } = deps;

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

  handle("budget:summary", () => buildBudgetSummary(finance, deps.language()));
}

export type Broadcast = <E extends EventChannel>(event: E, payload: EventPayload<E>) => void;

/** Sends an event to the renderer (if the window exists). */
export function createBroadcaster(getWindow: () => BrowserWindow | null): Broadcast {
  return (event, payload) => {
    const window = getWindow();
    if (window && !window.isDestroyed()) window.webContents.send(event, payload);
  };
}
