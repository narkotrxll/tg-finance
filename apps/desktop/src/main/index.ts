/**
 * Electron main process entry point: opens the database, wires the budget engine to IPC
 * and owns the app lifecycle.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, nativeTheme, type BrowserWindow } from "electron";
import { resolveLanguage } from "@shared/language";
import { BudgetStore } from "./budget-store";
import { seedDemo } from "./demo";
import { createBroadcaster, registerIpc } from "./ipc/register";
import { hardenApp } from "./ipc/security";
import { SettingsStore } from "./settings";
import { createMainWindow, showWindow, titleBarColors } from "./window";

/** Made-up data in memory, for development and screenshots. Never in the packaged app. */
const demo = !app.isPackaged && process.env["BUBLIK_DEMO"] === "1";

/** How often the app looks for changes the bot wrote to a shared database. */
const EXTERNAL_CHANGE_CHECK_MS = 4000;

let mainWindow: BrowserWindow | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId("io.github.narkotrxll.bublik");
  app.on("second-instance", () => showWindow(mainWindow));
  void app.whenReady().then(main);
}

async function main(): Promise<void> {
  hardenApp();
  const userData = app.getPath("userData");

  const settings = new SettingsStore(demo ? null : join(userData, "settings.json"), (w) => console.warn(w));
  await settings.load();
  const language = () => resolveLanguage(settings.get().language, app.getPreferredSystemLanguages());

  const store = new BudgetStore();
  const reopenDatabase = () => {
    const botDatabase = settings.get().databasePath;
    store.open(demo ? ":memory:" : (botDatabase ?? join(userData, "bublik.db")), userData);
  };
  const botDatabase = settings.get().databasePath;
  if (botDatabase !== null && !existsSync(botDatabase)) {
    // The bot's folder moved or was deleted: fall back to the app's own database.
    console.warn(`The bot database ${botDatabase} is gone; using the app's own database`);
    await settings.update({ databasePath: null });
  }
  reopenDatabase();
  if (demo) await seedDemo(store.db, store.finance, language());

  const applyTheme = () => {
    nativeTheme.themeSource = settings.get().theme;
    if (mainWindow && !mainWindow.isDestroyed() && process.platform !== "darwin") {
      mainWindow.setTitleBarOverlay(titleBarColors(nativeTheme.shouldUseDarkColors));
    }
  };

  const broadcast = createBroadcaster(() => mainWindow);
  registerIpc({
    store,
    settings,
    getWindow: () => mainWindow,
    reopenDatabase,
    language,
    demo,
    broadcast,
    onSettingsChanged: applyTheme,
  });
  nativeTheme.on("updated", applyTheme);

  // The bot keeps writing to a shared database (bank sync, messages): show it as it happens.
  setInterval(() => {
    if (store.changedElsewhere()) broadcast("budget:changed", undefined);
  }, EXTERNAL_CHANGE_CHECK_MS).unref();

  nativeTheme.themeSource = settings.get().theme;
  mainWindow = createMainWindow({ dark: nativeTheme.shouldUseDarkColors });
  mainWindow.on("closed", () => (mainWindow = null));

  app.on("activate", () => {
    if (mainWindow === null) mainWindow = createMainWindow({ dark: nativeTheme.shouldUseDarkColors });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => store.close());
}
