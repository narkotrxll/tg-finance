/**
 * The database the app works on: its own `bublik.db`, or the Telegram bot's file when the
 * person connected it. Switching closes one connection and opens the other.
 *
 * The bot may write to its file at any time. SQLite raises `data_version` on a connection
 * whenever another connection commits, so a cheap periodic check is enough to notice it.
 */
import { dirname } from "node:path";
import Database from "better-sqlite3";
import { FinanceService } from "@bublik/core/engine/service.js";
import { initSecretKey } from "@bublik/core/security/secrets.js";
import { AppException } from "@shared/errors";
import { openDatabase, type DatabaseConnection } from "./database";

export class BudgetStore {
  private connection: DatabaseConnection | null = null;
  private service: FinanceService | null = null;
  private dataVersion = 0;

  /** Opens `filePath` (creating and migrating it if needed); ":memory:" for demo mode. */
  open(filePath: string, keyFolder: string): void {
    this.close();
    // Bank tokens are encrypted with the key kept next to the database, the same file the bot uses.
    initSecretKey({ keyFilePath: `${filePath === ":memory:" ? keyFolder : dirname(filePath)}/.encryption-key` });
    this.connection = openDatabase(filePath);
    this.service = new FinanceService(this.connection.db);
    this.dataVersion = this.readDataVersion();
  }

  get finance(): FinanceService {
    if (!this.service) throw new AppException("noDatabase", "The database is not open.");
    return this.service;
  }

  get db(): DatabaseConnection["db"] {
    if (!this.connection) throw new AppException("noDatabase", "The database is not open.");
    return this.connection.db;
  }

  /** A consistent copy of the open database at `filePath`, even while the bot writes to it. */
  async backupTo(filePath: string): Promise<void> {
    if (!this.connection) throw new AppException("noDatabase", "The database is not open.");
    await this.connection.sqlite.backup(filePath);
  }

  /** True when another process (the bot) committed since the last check. */
  changedElsewhere(): boolean {
    if (!this.connection) return false;
    const version = this.readDataVersion();
    if (version === this.dataVersion) return false;
    this.dataVersion = version;
    return true;
  }

  close(): void {
    this.connection?.sqlite.close();
    this.connection = null;
    this.service = null;
  }

  private readDataVersion(): number {
    return Number(this.connection?.sqlite.pragma("data_version", { simple: true }) ?? 0);
  }
}

/**
 * Whether a file is a Bublik (bot) database: an SQLite file with the budget tables.
 * Opened read-only, so checking never changes or creates anything.
 */
export function isBublikDatabase(filePath: string): boolean {
  let sqlite: Database.Database | null = null;
  try {
    sqlite = new Database(filePath, { readonly: true, fileMustExist: true });
    const table = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'financial_profile'")
      .get();
    return table !== undefined;
  } catch {
    return false;
  } finally {
    sqlite?.close();
  }
}
