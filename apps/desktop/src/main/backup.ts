/**
 * Copies of the budget: one the person saves wherever they like, a daily one kept next to the
 * app's database, and restoring the app's own database from either of them or from the bot's
 * finance.db.
 *
 * Copies are made with SQLite's online backup, so they are consistent even while the bot is
 * writing, and are saved as one self-contained file (no -wal or -shm next to it).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { decryptSecret, reencryptSecret } from "@bublik/core/security/secrets.js";
import type { BackupFile, BackupState } from "@shared/domain";
import { AppException } from "@shared/errors";
import type { BudgetStore } from "./budget-store";

/** How many daily copies are kept; older ones are deleted. */
export const DAILY_COPIES_KEPT = 7;
const DAILY_NAME = /^bublik-(\d{4}-\d{2}-\d{2})\.db$/;
const KEY_FILE = ".encryption-key";

/** `bublik-2026-10-26.db`, in local time: the name of a day's copy and the default for a saved one. */
export function copyName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `bublik-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.db`;
}

/** Saves a copy of the open database to `filePath`, replacing a file that is already there. */
export async function saveCopy(store: BudgetStore, filePath: string): Promise<void> {
  const part = `${filePath}.part`;
  try {
    await store.backupTo(part);
    singleFile(part);
    renameSync(part, filePath);
  } finally {
    rmSync(part, { force: true });
  }
}

/** Today's copy into `folder`, unless there already is one. Returns its path when it made one. */
export async function writeDailyCopy(store: BudgetStore, folder: string, now = new Date()): Promise<string | null> {
  const filePath = join(folder, copyName(now));
  if (existsSync(filePath)) return null;
  mkdirSync(folder, { recursive: true });
  await saveCopy(store, filePath);
  for (const old of dailyCopies(folder).slice(DAILY_COPIES_KEPT)) rmSync(old.filePath, { force: true });
  return filePath;
}

/** The copy taken right before a restore replaces the data; never deleted automatically. */
export async function writeSafetyCopy(store: BudgetStore, folder: string, now = new Date()): Promise<string> {
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const filePath = join(folder, copyName(now).replace(".db", `-before-restore-${time}.db`));
  mkdirSync(folder, { recursive: true });
  await saveCopy(store, filePath);
  return filePath;
}

/** Daily copies in `folder`, newest first. */
export function dailyCopies(folder: string): { filePath: string; day: string; bytes: number; savedAt: Date }[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .map((name) => ({ name, day: DAILY_NAME.exec(name)?.[1] }))
    .filter((entry): entry is { name: string; day: string } => entry.day !== undefined)
    .map(({ name, day }) => {
      const filePath = join(folder, name);
      const stat = statSync(filePath);
      return { filePath, day, bytes: stat.size, savedAt: stat.mtime };
    })
    .sort((a, b) => b.day.localeCompare(a.day));
}

export function backupState(folder: string, options: { automatic: boolean; canRestore: boolean }): BackupState {
  const copies = dailyCopies(folder);
  const latest = copies[0];
  return {
    ...options,
    kept: DAILY_COPIES_KEPT,
    count: copies.length,
    latest: latest ? { savedAt: latest.savedAt.toISOString(), bytes: latest.bytes } : null,
  };
}

/**
 * What a file holds, for the person to confirm before it replaces their data. Throws `notBackup`
 * when it is not a Bublik database. Opened read-only, so looking never changes the file.
 */
export function inspectBackup(filePath: string): BackupFile {
  let sqlite: Database.Database | null = null;
  try {
    sqlite = new Database(filePath, { readonly: true, fileMustExist: true });
    const profile = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'financial_profile'")
      .get();
    if (profile === undefined) throw new AppException("notBackup", "This file is not a Bublik database.");
    const operations = sqlite.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM transactions").get() as {
      n: number;
      last: number | null;
    };
    const tokens = sqlite.prepare("SELECT token FROM monobank_accounts").all() as { token: string }[];
    const sourceKey = readKey(filePath);
    const opens = (token: string) =>
      decryptSecret(token) !== null || (sourceKey !== null && reencryptSecret(token, sourceKey) !== null);
    return {
      name: filePath.split(/[\\/]/).pop() ?? filePath,
      changedAt: statSync(filePath).mtime.toISOString(),
      budgets: (sqlite.prepare("SELECT COUNT(*) AS n FROM financial_profile").get() as { n: number }).n,
      operations: operations.n,
      lastOperation: operations.last === null ? null : new Date(operations.last * 1000).toISOString(),
      cards: tokens.length,
      cardsToReconnect: tokens.filter((row) => !opens(row.token)).length,
    };
  } catch (error) {
    if (error instanceof AppException) throw error;
    throw new AppException("notBackup", `Cannot read ${filePath}: ${String(error)}`);
  } finally {
    sqlite?.close();
  }
}

/**
 * Copies `source` into `workFile`, ready to take the place of the app's database. Bank tokens the
 * source's own key opens (the bot keeps its key next to finance.db) are moved to the app's key,
 * which must be the active one.
 */
export async function prepareRestore(source: string, workFile: string): Promise<void> {
  rmSync(workFile, { force: true });
  const from = new Database(source, { readonly: true, fileMustExist: true });
  try {
    await from.backup(workFile);
  } finally {
    from.close();
  }
  const sourceKey = readKey(source);
  const sqlite = new Database(workFile);
  try {
    sqlite.pragma("journal_mode = DELETE");
    const profile = sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'financial_profile'").get();
    if (profile === undefined) throw new AppException("notBackup", "This file is not a Bublik database.");
    if (sourceKey !== null) {
      const update = sqlite.prepare("UPDATE monobank_accounts SET token = ? WHERE id = ?");
      const rows = sqlite.prepare("SELECT id, token FROM monobank_accounts").all() as { id: number; token: string }[];
      for (const row of rows) {
        if (decryptSecret(row.token) !== null) continue;
        const moved = reencryptSecret(row.token, sourceKey);
        if (moved !== null) update.run(moved, row.id);
      }
    }
  } catch (error) {
    sqlite.close();
    rmSync(workFile, { force: true });
    throw error;
  }
  sqlite.close();
}

/** Puts a prepared file in place of a closed database. */
export function replaceDatabase(prepared: string, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  rmSync(`${target}-wal`, { force: true });
  rmSync(`${target}-shm`, { force: true });
  renameSync(prepared, target);
}

/** One file, not a WAL database that needs its -wal next to it. */
function singleFile(filePath: string): void {
  const sqlite = new Database(filePath);
  try {
    sqlite.pragma("journal_mode = DELETE");
  } finally {
    sqlite.close();
  }
}

function readKey(databasePath: string): string | null {
  const keyFile = join(dirname(databasePath), KEY_FILE);
  return existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : null;
}
