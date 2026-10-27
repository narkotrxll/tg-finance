/**
 * Electron main process entry point: opens the database, wires the budget engine to IPC
 * and owns the app lifecycle.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, nativeTheme, Notification, type BrowserWindow } from "electron";
import { MonobankSync } from "@bublik/core/services/monobank_sync.js";
import { resolveLanguage } from "@shared/language";
import { formatMoney } from "@shared/money";
import { writeDailyCopy } from "./backup";
import { buildBudgetSummary } from "./budget";
import { BudgetStore } from "./budget-store";
import { seedDemo } from "./demo";
import { createBroadcaster, registerIpc, type Broadcast } from "./ipc/register";
import { hardenApp } from "./ipc/security";
import { purchaseReminders } from "./impulse";
import { lastOperationId, newOperationNotices, type Notice } from "./notifier";
import { iconPath } from "./paths";
import { SettingsStore } from "./settings";
import { MAIN_TEXTS } from "./texts";
import { createTray, type AppTray } from "./tray";
import { Updater } from "./updater";
import { createMainWindow, showWindow, titleBarColors } from "./window";

/** Made-up data in memory, for development and screenshots. Never in the packaged app. */
const demo = !app.isPackaged && process.env["BUBLIK_DEMO"] === "1";

/** How often the app looks for changes the bot wrote to a shared database. */
const EXTERNAL_CHANGE_CHECK_MS = 4000;
const REMINDER_CHECK_MS = 30_000;
/** How often the bank sync looks for a card that is due (each token still gets one request a minute). */
const BANK_SYNC_TICK_MS = 15_000;
/** How often the app checks that today's copy of the data exists (it makes one a day). */
const DAILY_COPY_CHECK_MS = 60 * 60 * 1000;
/** Changes come in bursts (a sync stores several operations): look at them once they settle. */
const CHANGE_SETTLE_MS = 800;
/** Started with the system: straight into the tray. */
const startedHidden =
  process.argv.includes("--hidden") || (process.platform === "darwin" && app.getLoginItemSettings().wasOpenedAtLogin);

let mainWindow: BrowserWindow | null = null;
let tray: AppTray | null = null;
/** Set by "Quit": closing the window then really closes it instead of hiding it in the tray. */
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId("io.github.narkotrxll.bublik");
  app.on("second-instance", () => openWindow());
  void app.whenReady().then(main);
}

async function main(): Promise<void> {
  hardenApp();
  const userData = app.getPath("userData");

  const settings = new SettingsStore(demo ? null : join(userData, "settings.json"), (w) => console.warn(w));
  await settings.load();
  const language = () => resolveLanguage(settings.get().language, app.getPreferredSystemLanguages());

  const send = createBroadcaster(() => mainWindow);
  // Any change to the data may be a new card operation, and changes today's limit in the tray.
  let settleTimer: NodeJS.Timeout | null = null;
  const broadcast: Broadcast = (event, payload) => {
    send(event, payload);
    if (event !== "budget:changed") return;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => void lookAtChanges(), CHANGE_SETTLE_MS);
  };
  const store = new BudgetStore();
  /** The newest operation already seen; -1 until the open database has been looked at. */
  let seenOperationId = -1;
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
    seenOperationId = -1;
    void lastOperationId(store.db).then((id) => (seenOperationId = id));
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

  // Notifications are kept until clicked or gone: on Windows a dropped one cannot be clicked.
  const shown = new Set<Notification>();
  const notify = (notice: Notice, onClick?: () => void) => {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title: notice.title, body: notice.body, icon: iconPath("icon.png") });
    shown.add(notification);
    const forget = () => shown.delete(notification);
    notification.on("click", () => {
      forget();
      onClick?.();
    });
    notification.on("close", forget);
    notification.show();
  };

  async function lookAtChanges(): Promise<void> {
    try {
      const lang = language();
      if (!demo && seenOperationId >= 0) {
        const { lastId, notices } = await newOperationNotices(
          store.finance,
          store.db,
          seenOperationId,
          settings.get(),
          lang
        );
        seenOperationId = lastId;
        for (const notice of notices) {
          notify(notice, () => {
            openWindow();
            send("ui:command", "operations");
          });
        }
      }
      updateTray();
    } catch (error) {
      console.warn(`Looking at new operations failed: ${String(error)}`);
    }
  }

  /** The tray's menu in the current language, and today's limit in its tooltip. */
  function updateTray(): void {
    if (!tray) return;
    const lang = language();
    const texts = MAIN_TEXTS[lang];
    void buildBudgetSummary(store.finance, lang)
      .then((summary) => {
        if (!summary) return null;
        const left = summary.today.remaining;
        const amount = formatMoney(Math.abs(left), summary.currency, lang, true);
        return left >= 0 ? texts.canSpend(amount) : texts.over(amount);
      })
      .catch(() => null)
      .then((status) => tray?.update(texts, status));
  }

  // Starting with the system only for the installed app: in development it would register Electron itself.
  const applyLoginItem = () => {
    if (!app.isPackaged || demo || (process.platform !== "win32" && process.platform !== "darwin")) return;
    app.setLoginItemSettings({ openAtLogin: settings.get().launchAtLogin, args: ["--hidden"] });
  };

  const applyTheme = () => {
    nativeTheme.themeSource = settings.get().theme;
    if (mainWindow && !mainWindow.isDestroyed() && process.platform !== "darwin") {
      mainWindow.setTitleBarOverlay(titleBarColors(nativeTheme.shouldUseDarkColors));
    }
  };

  // Only the installed app updates itself: on Windows, and on Linux as an AppImage.
  const canUpdate =
    app.isPackaged &&
    !demo &&
    (process.platform === "win32" || (process.platform === "linux" && !!process.env["APPIMAGE"]));
  const updater = new Updater(canUpdate, {
    changed: (state) => send("update:changed", state),
    ready: (version) => {
      const texts = MAIN_TEXTS[language()];
      notify({ title: texts.updateReady(version), body: texts.updateReadyBody }, () => openWindow());
    },
  });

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
    updater,
    broadcast,
    onSettingsChanged: () => {
      applyTheme();
      applyLoginItem();
      updateTray();
    },
  });
  applyLoginItem();
  nativeTheme.on("updated", applyTheme);

  // When the time to think a purchase over is up, ask again (the bot asks in Telegram for its own).
  const reminded = new Set<number>();
  setInterval(() => {
    const lang = language();
    void purchaseReminders(store.finance, reminded, lang)
      .then((notices) => {
        for (const notice of notices) {
          notify(notice, () => {
            openWindow();
            send("ui:command", "today");
          });
        }
      })
      .catch((error) => console.warn(`Purchase reminders failed: ${String(error)}`));
  }, REMINDER_CHECK_MS).unref();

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
  tray = createTray({
    open: () => openWindow(),
    addExpense: () => {
      openWindow();
      send("ui:command", "addExpense");
    },
    quit: () => {
      quitting = true;
      app.quit();
    },
  });
  updateTray();

  // Closing the window keeps the app in the tray (unless the person turned that off); said once.
  let toldAboutTray = false;
  createWindow = (hidden) => {
    const window = createMainWindow({ dark: nativeTheme.shouldUseDarkColors, hidden });
    window.on("close", (event) => {
      if (quitting || !tray || !settings.get().keepInTray) return;
      event.preventDefault();
      window.hide();
      if (!toldAboutTray) {
        toldAboutTray = true;
        const texts = MAIN_TEXTS[language()];
        notify({ title: texts.inTray, body: texts.inTrayBody }, () => openWindow());
      }
    });
    window.on("closed", () => (mainWindow = null));
    return window;
  };
  mainWindow = createWindow(startedHidden);
  updater.start();

  app.on("activate", () => openWindow());
  app.on("before-quit", () => (quitting = true));
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", () => {
    bankSync?.stop();
    tray?.destroy();
    store.close();
  });
}

let createWindow: ((hidden: boolean) => BrowserWindow) | null = null;

/** Shows the window, making it again if it was closed. */
function openWindow(): void {
  if (mainWindow === null && createWindow) mainWindow = createWindow(false);
  showWindow(mainWindow);
}
