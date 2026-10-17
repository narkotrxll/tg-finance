/**
 * Locations of bundled resources: next to `app.asar` in the packaged app
 * (electron-builder `extraResources`), in the repository during development.
 */
import { join } from "node:path";
import { app } from "electron";

export function resourcesRoot(): string {
  return app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources");
}

export function iconPath(name: string): string {
  return join(resourcesRoot(), "icons", name);
}
