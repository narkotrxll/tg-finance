/**
 * The app's own SQLite database, with the same schema and migrations as the bot.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import type { DatabaseInstance } from "@bublik/core/db/types.js";

export interface DatabaseConnection {
  db: DatabaseInstance;
  sqlite: Database.Database;
}

/** Opens (and creates or migrates) the database; ":memory:" for demo mode and tests. */
export function openDatabase(filePath: string): DatabaseConnection {
  if (filePath !== ":memory:") mkdirSync(dirname(filePath), { recursive: true });
  const sqlite = new Database(filePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("synchronous = NORMAL");
  initDatabaseTables(sqlite);
  return { db: drizzle(sqlite, { schema }), sqlite };
}
