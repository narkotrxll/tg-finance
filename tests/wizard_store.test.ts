import { describe, it, expect, afterEach } from "vitest";
import Database from "better-sqlite3";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { wizardStore } from "../src/bot/wizard.js";

describe("Wizard steps survive a restart", () => {
  let sqlite: Database.Database;

  afterEach(() => {
    wizardStore.clearState("u1");
    wizardStore.clearState("u2");
    wizardStore.deleteTemp("t1");
    sqlite.close();
  });

  function freshStore(db: Database.Database) {
    // A new process: the module singleton is reused, so clear memory and reload from the database
    (wizardStore as any).states.clear();
    (wizardStore as any).tempPayloads.clear();
    wizardStore.attach(db);
  }

  it("restores a wizard step and a temporary payload from the database", () => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    wizardStore.attach(sqlite);

    wizardStore.setState("u1", { step: "awaiting_goal_target", data: { name: "Відпустка" } });
    wizardStore.setTemp("t1", { name: "Оренда", amountCents: 1_200_000 });

    freshStore(sqlite);
    expect(wizardStore.getState("u1")).toEqual({ step: "awaiting_goal_target", data: { name: "Відпустка" } });
    expect(wizardStore.getTemp("t1")).toEqual({ name: "Оренда", amountCents: 1_200_000 });

    wizardStore.clearState("u1");
    freshStore(sqlite);
    expect(wizardStore.getState("u1")).toBeUndefined();
  });

  it("never writes a bank token to disk", () => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    wizardStore.attach(sqlite);

    wizardStore.setState("u2", { step: "awaiting_mono_label", data: { monoToken: "secret-token" } });
    expect(wizardStore.getState("u2")?.data?.monoToken).toBe("secret-token");
    const rows = sqlite.prepare("SELECT payload FROM wizard_states").all() as Array<{ payload: string }>;
    expect(rows.some((r) => r.payload.includes("secret-token"))).toBe(false);
  });

  it("forgets wizards older than an hour", () => {
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    sqlite
      .prepare("INSERT INTO wizard_states (kind, key, payload, updated_at) VALUES ('state', 'u1', ?, ?)")
      .run(JSON.stringify({ step: "awaiting_goal_name" }), Date.now() - 2 * 60 * 60_000);
    freshStore(sqlite);
    expect(wizardStore.getState("u1")).toBeUndefined();
  });
});
