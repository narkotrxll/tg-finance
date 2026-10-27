/**
 * The tray icon: open the window, add an expense, quit. Its tooltip carries today's limit,
 * so a glance at the tray answers "how much can I still spend".
 */
import { Menu, nativeImage, Tray } from "electron";
import { iconPath } from "./paths";
import type { MainTexts } from "./texts";

export interface AppTray {
  /** New words after a language change, and the tooltip line under the app's name. */
  update(texts: MainTexts, status: string | null): void;
  destroy(): void;
}

export function createTray(actions: { open: () => void; addExpense: () => void; quit: () => void }): AppTray {
  const image = nativeImage.createFromPath(iconPath("icon.png")).resize({ width: 16, height: 16, quality: "best" });
  const tray = new Tray(image);
  tray.on("click", actions.open);
  tray.on("double-click", actions.open);
  return {
    update(texts, status) {
      tray.setToolTip(status ? `${texts.appName}\n${status}` : texts.appName);
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: texts.open, click: actions.open },
          { label: texts.addExpense, click: actions.addExpense },
          { type: "separator" },
          { label: texts.quit, click: actions.quit },
        ])
      );
    },
    destroy: () => tray.destroy(),
  };
}
