import fs from "node:fs";
import path from "node:path";
import Database, { type Database as BetterSqlite3Database } from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { env } from "../config/env.js";

import type { DatabaseInstance } from "@bublik/core/db/types.js";

export type { DatabaseInstance };

export interface DatabaseConnection {
  db: DatabaseInstance;
  sqlite: BetterSqlite3Database;
}

export function createDatabase(dbPath?: string): DatabaseConnection {
  const filePath = dbPath || env.DATABASE_URL;
  if (filePath !== ":memory:") {
    // e.g. ./data/finance.db — create the folder on first start
    fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  }
  const sqlite = new Database(filePath);
  // SQLite performance and relational integrity pragmas
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("synchronous = NORMAL");

  // Tables and column migrations are applied by initDatabaseTables() in ./migrate.ts
  const db = drizzle(sqlite, { schema });
  return { db, sqlite };
}

const connection: DatabaseConnection = createDatabase();
export const db = connection.db;
export const sqlite: Database.Database = connection.sqlite;
