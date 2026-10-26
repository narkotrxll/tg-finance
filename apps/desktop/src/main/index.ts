/**
 * Electron main process entry point: opens the database, wires the budget engine to IPC
 * and owns the app lifecycle.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, nativeTheme, type BrowserWindow } from "electron";
import { MonobankSync } from "@bublik/core/services/monobank_sync.js";
import { resolveLanguage } from "@shared/language";
import { writeDailyCopy } from "./backup";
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
/** How often the bank sync looks for a card that is due (each token still gets one request a minute). */
const BANK_SYNC_TICK_MS = 15_000;
/** How often the app checks that today's copy of the data exists (it makes one a day). */
const DAILY_COPY_CHECK_MS = 60 * 60 * 1000;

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

  const broadcast = createBroadcaster(() => mainWindow);
  const store = new BudgetStore();
  let bankSync: MonobankSync | null = null;
  const ownDatabase = join(userData, "bublik.db");
  const backupFolder = join(userData, "backups");
  const closeDatabase = () => {
    bankSync?.stop();
    bankSync = null;
    store.close();
  };
  const reopenDatabase = () => {
    closeDatabase();
    const botDatabase = settings.get().databasePath;
    store.open(demo ? ":memory:" : (botDatabase ?? ownDatabase), userData);
    if (!demo) {
      // With the bot's database the bot syncs whenever it runs; the app only while it is stopped.
      bankSync = new MonobankSync(store.finance, {
        lease: { holder: "desktop", preferred: false },
        onDataChanged: () => broadcast("budget:changed", undefined),
      });
      bankSync.start(BANK_SYNC_TICK_MS);
    }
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

  registerIpc({
    store,
    bank: () => ({ finance: store.finance, sync: bankSync, sharedWithBot: settings.get().databasePath !== null }),
    settings,
    getWindow: () => mainWindow,
    reopenDatabase,
    closeDatabase,
    backups: { folder: backupFolder, ownDatabase },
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

  // A copy of the data once a day (of whichever database is open), the last week of them kept.
  if (!demo) {
    const dailyCopy = () =>
      void writeDailyCopy(store, backupFolder).catch((error: unknown) =>
        console.warn(`The daily copy failed: ${String(error)}`)
      );
    dailyCopy();
    setInterval(dailyCopy, DAILY_COPY_CHECK_MS).unref();
  }

  nativeTheme.themeSource = settings.get().theme;
  mainWindow = createMainWindow({ dark: nativeTheme.shouldUseDarkColors });
  mainWindow.on("closed", () => (mainWindow = null));

  app.on("activate", () => {
    if (mainWindow === null) mainWindow = createMainWindow({ dark: nativeTheme.shouldUseDarkColors });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => {
    bankSync?.stop();
    store.close();
  });
}
