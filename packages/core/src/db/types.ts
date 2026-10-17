import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as schema from "./schema.js";

/** The drizzle database every service works with; the app that opens the SQLite file creates it. */
export type DatabaseInstance = BetterSQLite3Database<typeof schema>;
