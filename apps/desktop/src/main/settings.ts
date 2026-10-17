/**
 * App settings in `settings.json` under the user data folder. A broken or partial file
 * falls back to defaults field by field, so one bad value never resets everything.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { DEFAULT_SETTINGS, SettingsSchema, type Settings, type SettingsPatch } from "@shared/domain";

export class SettingsStore {
  private current: Settings = { ...DEFAULT_SETTINGS };

  constructor(
    private readonly filePath: string | null,
    private readonly warn: (message: string) => void = () => {}
  ) {}

  async load(): Promise<Settings> {
    if (this.filePath === null) return this.current;
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(this.filePath, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.warn(`Settings unreadable: ${String(error)}`);
      return this.current;
    }
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    if (raw && typeof raw === "object") {
      for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
        const field = SettingsSchema.shape[key].safeParse((raw as Record<string, unknown>)[key]);
        if (field.success) merged[key] = field.data;
      }
    }
    this.current = SettingsSchema.parse(merged);
    return this.current;
  }

  get(): Settings {
    return this.current;
  }

  async update(patch: SettingsPatch): Promise<Settings> {
    this.current = SettingsSchema.parse({ ...this.current, ...patch });
    if (this.filePath !== null) {
      // Write to a temporary file first so a crash never leaves half a file behind.
      await mkdir(dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.tmp`;
      await writeFile(temporary, JSON.stringify(this.current, null, 2), "utf8");
      await rename(temporary, this.filePath);
    }
    return this.current;
  }
}
