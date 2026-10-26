/**
 * Updates of the installed app from this repository's GitHub Releases (electron-updater).
 *
 * A new version downloads by itself and installs when the app quits, or at once with
 * "Restart and update". While the repository is private, or offline, checking simply fails;
 * that is shown only in Settings, never as a nag.
 */
import electronUpdater from "electron-updater";
import type { UpdateState } from "@shared/domain";

const { autoUpdater } = electronUpdater;

/** The first look a little after start, so it does not slow the window down; then a few times a day. */
const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export class Updater {
  private state: UpdateState;

  constructor(
    private readonly enabled: boolean,
    private readonly events: { changed: (state: UpdateState) => void; ready: (version: string) => void }
  ) {
    this.state = { status: enabled ? "idle" : "unavailable", version: null, percent: null, checkedAt: null };
    if (!enabled) return;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = null;
    const checked = () => new Date().toISOString();
    autoUpdater.on("checking-for-update", () => this.set({ status: "checking" }));
    autoUpdater.on("update-not-available", () => this.set({ status: "upToDate", checkedAt: checked() }));
    autoUpdater.on("update-available", (info) =>
      this.set({ status: "downloading", version: info.version, percent: 0, checkedAt: checked() })
    );
    autoUpdater.on("download-progress", (progress) => this.set({ percent: Math.floor(progress.percent) }));
    autoUpdater.on("update-downloaded", (info) => {
      this.set({ status: "ready", version: info.version, percent: null });
      this.events.ready(info.version);
    });
    autoUpdater.on("error", (error) => {
      console.warn(`Update check failed: ${error.message}`);
      // A version already downloaded still installs; otherwise the next check tries again.
      if (this.state.status !== "ready") this.set({ status: "failed", percent: null, checkedAt: checked() });
    });
  }

  get current(): UpdateState {
    return this.state;
  }

  start(): void {
    if (!this.enabled) return;
    setTimeout(() => void this.check(), FIRST_CHECK_MS).unref();
    setInterval(() => void this.check(), CHECK_EVERY_MS).unref();
  }

  async check(): Promise<UpdateState> {
    const busy = ["checking", "downloading", "ready"].includes(this.state.status);
    if (this.enabled && !busy) await autoUpdater.checkForUpdates().catch(() => {});
    return this.state;
  }

  /** Quits and runs the downloaded installer, which opens the app again. */
  install(): void {
    if (this.state.status === "ready") autoUpdater.quitAndInstall(false, true);
  }

  private set(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.events.changed(this.state);
  }
}
