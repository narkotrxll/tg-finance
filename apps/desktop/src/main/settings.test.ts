import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/domain";
import { SettingsStore } from "./settings";

describe("SettingsStore", () => {
  let dir: string;
  beforeEach(async () => (dir = await mkdtemp(join(tmpdir(), "bublik-settings-"))));
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("starts with defaults when there is no file", async () => {
    expect(await new SettingsStore(join(dir, "settings.json")).load()).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps the valid fields of a damaged file", async () => {
    const file = join(dir, "settings.json");
    await writeFile(file, JSON.stringify({ theme: "light", language: "klingon" }));
    expect(await new SettingsStore(file).load()).toEqual({ ...DEFAULT_SETTINGS, theme: "light" });
  });

  it("saves updates", async () => {
    const file = join(dir, "settings.json");
    const store = new SettingsStore(file);
    await store.update({ language: "en" });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ ...DEFAULT_SETTINGS, language: "en" });
  });
});
