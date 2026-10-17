/**
 * Electron main process entry point: opens the database, wires the budget engine to IPC
 * and owns the app lifecycle.
 */
import { join } from "node:path";
import { app, nativeTheme, type BrowserWindow } from "electron";
import { FinanceService } from "@bublik/core/engine/service.js";
import { initSecretKey } from "@bublik/core/security/secrets.js";
import { openDatabase } from "./database";
import { seedDemo } from "./demo";
import { createBroadcaster, registerIpc } from "./ipc/register";
import { hardenApp } from "./ipc/security";
import { resolveLanguage } from "@shared/language";
import { SettingsStore } from "./settings";
import { createMainWindow, showWindow, titleBarColors } from "./window";

/** Made-up data in memory, for development and screenshots. Never in the packaged app. */
const demo = !app.isPackaged && process.env["BUBLIK_DEMO"] === "1";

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

  // Bank tokens are encrypted with a key kept next to the database, as in the bot.
  initSecretKey({ keyFilePath: join(userData, ".encryption-key") });
  const { db, sqlite } = openDatabase(demo ? ":memory:" : join(userData, "bublik.db"));
  const finance = new FinanceService(db);
  if (demo) await seedDemo(db, finance, language());

  const applyTheme = () => {
    nativeTheme.themeSource = settings.get().theme;
    if (mainWindow && !mainWindow.isDestroyed() && process.platform !== "darwin") {
      mainWindow.setTitleBarOverlay(titleBarColors(nativeTheme.shouldUseDarkColors));
    }
  };

  registerIpc({
    finance,
    settings,
    language,
    demo,
    broadcast: createBroadcaster(() => mainWindow),
    onSettingsChanged: applyTheme,
  });
  nativeTheme.on("updated", applyTheme);

  nativeTheme.themeSource = settings.get().theme;
  mainWindow = createMainWindow({ dark: nativeTheme.shouldUseDarkColors });
  mainWindow.on("closed", () => (mainWindow = null));

  app.on("activate", () => {
    if (mainWindow === null) mainWindow = createMainWindow({ dark: nativeTheme.shouldUseDarkColors });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => sqlite.close());
}
