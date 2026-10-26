import { fileURLToPath } from "node:url";
import { app, BrowserWindow, nativeImage } from "electron";
import { iconPath } from "./paths";
import { rendererDevUrl } from "./ipc/security";

const DARK_BACKGROUND = "#0c0b0a";
const LIGHT_BACKGROUND = "#faf8f5";

/** Colours of the native caption buttons, matched to the UI theme. */
export function titleBarColors(dark: boolean): { color: string; symbolColor: string } {
  return dark
    ? { color: DARK_BACKGROUND, symbolColor: "#a8a29a" }
    : { color: LIGHT_BACKGROUND, symbolColor: "#57524b" };
}

/** `hidden`: started with the system, the window waits in the tray until it is asked for. */
export function createMainWindow(options: { dark: boolean; hidden?: boolean }): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: "Bublik",
    backgroundColor: titleBarColors(options.dark).color,
    icon: nativeImage.createFromPath(iconPath("icon.png")),
    // Our own title bar with native caption buttons (keeps Windows Snap Layouts working).
    titleBarStyle: "hidden",
    ...(process.platform === "darwin"
      ? { trafficLightPosition: { x: 14, y: 13 } }
      : { titleBarOverlay: { ...titleBarColors(options.dark), height: 40 } }),
    webPreferences: {
      preload: fileURLToPath(new URL("../preload/index.cjs", import.meta.url)),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  if (!options.hidden) window.once("ready-to-show", () => window.show());

  const devUrl = rendererDevUrl();
  if (devUrl !== null) {
    void window.loadURL(devUrl);
  } else {
    void window.loadFile(fileURLToPath(new URL("../renderer/index.html", import.meta.url)));
  }
  return window;
}

export function showWindow(window: BrowserWindow | null): void {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}
