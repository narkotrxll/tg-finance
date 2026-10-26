import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@bublik/core/db/schema.js";
import { initDatabaseTables } from "@bublik/core/db/migrate.js";
import { FinanceService } from "@bublik/core/engine/service.js";
import {
  configureSecretKey,
  decryptSecret,
  encryptSecret,
  initSecretKey,
  isEncryptedSecret,
  reencryptSecret,
} from "@bublik/core/security/secrets.js";
import { LoginAttemptLimiter, passwordsMatch } from "../src/security/auth.js";
import { languageFromTelegram } from "@bublik/core/i18n/translations.js";

describe("Secrets encryption (AES-256-GCM)", () => {
  beforeEach(() => configureSecretKey("test-key-1"));

  it("round-trips a secret and never stores plaintext", () => {
    const encrypted = encryptSecret("uXyz-monobank-token");
    expect(isEncryptedSecret(encrypted)).toBe(true);
    expect(encrypted).not.toContain("uXyz-monobank-token");
    expect(decryptSecret(encrypted)).toBe("uXyz-monobank-token");
  });

  it("produces different ciphertexts for the same input (random IV)", () => {
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("passes legacy plaintext values through unchanged", () => {
    expect(decryptSecret("legacy_plain_token")).toBe("legacy_plain_token");
  });

  it("returns null when the key has changed", () => {
    const encrypted = encryptSecret("secret");
    configureSecretKey("another-key");
    expect(decryptSecret(encrypted)).toBeNull();
  });

  it("re-encrypts a value written with another installation's key", () => {
    configureSecretKey("bot-key");
    const fromBot = encryptSecret("token");
    configureSecretKey("app-key");
    const moved = reencryptSecret(fromBot, "bot-key\n");
    expect(moved).not.toBeNull();
    expect(decryptSecret(moved!)).toBe("token");
    expect(reencryptSecret(fromBot, "wrong-key")).toBeNull();
    expect(decryptSecret(reencryptSecret("plain", "bot-key")!)).toBe("plain");
  });

  describe("key file bootstrap", () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), "tg-finance-key-"));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it("prefers ENCRYPTION_KEY from the environment", () => {
      const keyFilePath = path.join(dir, ".encryption-key");
      expect(initSecretKey({ envKey: "from-env", keyFilePath })).toBe("env");
      expect(fs.existsSync(keyFilePath)).toBe(false);
    });

    it("generates a key file once and reuses it afterwards", () => {
      const keyFilePath = path.join(dir, ".encryption-key");
      expect(initSecretKey({ keyFilePath })).toBe("generated");
      const encrypted = encryptSecret("persisted");

      configureSecretKey("something-else");
      expect(initSecretKey({ keyFilePath })).toBe("file");
      expect(decryptSecret(encrypted)).toBe("persisted");
    });
  });
});

describe("Monobank tokens at rest", () => {
  let sqlite: Database.Database;
  let financeService: FinanceService;

  beforeEach(async () => {
    configureSecretKey("test-key-db");
    sqlite = new Database(":memory:");
    initDatabaseTables(sqlite);
    financeService = new FinanceService(drizzle(sqlite, { schema }));
    await financeService.setIncome({ userId: "u1", monthlyIncomeCents: 1000000 });
  });
  afterEach(() => sqlite.close());

  it("stores tokens encrypted but returns them decrypted", async () => {
    const created = await financeService.addMonobankAccount({
      userId: "u1",
      token: "real_token_value",
      accountName: "Card",
      accountId: "acc",
    });
    expect(created.token).toBe("real_token_value");

    const raw = sqlite.prepare("SELECT token FROM monobank_accounts").get() as { token: string };
    expect(isEncryptedSecret(raw.token)).toBe(true);
    expect(raw.token).not.toContain("real_token_value");

    const [loaded] = await financeService.getMonobankAccounts("u1");
    expect(loaded.token).toBe("real_token_value");
  });

  it("encrypts legacy plaintext tokens on migration", async () => {
    sqlite
      .prepare(
        "INSERT INTO monobank_accounts (user_id, token, account_name, account_id, created_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run("u1", "old_plain_token", "Old", "acc", Date.now());

    expect(await financeService.encryptLegacyMonobankTokens()).toBe(1);
    expect(await financeService.encryptLegacyMonobankTokens()).toBe(0);

    const raw = sqlite.prepare("SELECT token FROM monobank_accounts").get() as { token: string };
    expect(isEncryptedSecret(raw.token)).toBe(true);
    const [loaded] = await financeService.getAllMonobankAccounts();
    expect(loaded.token).toBe("old_plain_token");
  });

  it("returns an empty token instead of crashing when the key has changed", async () => {
    await financeService.addMonobankAccount({ userId: "u1", token: "t", accountName: "C", accountId: "a" });
    configureSecretKey("rotated-key");
    const [loaded] = await financeService.getMonobankAccounts("u1");
    expect(loaded.token).toBe("");
  });
});

describe("Password gate", () => {
  it("compares passwords exactly", () => {
    expect(passwordsMatch("s3cret", "s3cret")).toBe(true);
    expect(passwordsMatch("s3cret ", "s3cret")).toBe(false);
    expect(passwordsMatch("", "s3cret")).toBe(false);
  });

  it("locks a user after too many failures and unlocks after the timeout", () => {
    let now = 0;
    const limiter = new LoginAttemptLimiter(3, 10 * 60 * 1000, () => now);

    expect(limiter.registerFailure("u")).toBe(2);
    expect(limiter.registerFailure("u")).toBe(1);
    expect(limiter.lockedMinutesLeft("u")).toBe(0);
    expect(limiter.registerFailure("u")).toBe(0);
    expect(limiter.lockedMinutesLeft("u")).toBe(10);
    expect(limiter.lockedMinutesLeft("other")).toBe(0);

    now += 10 * 60 * 1000;
    expect(limiter.lockedMinutesLeft("u")).toBe(0);
    expect(limiter.registerFailure("u")).toBe(2);
  });

  it("reset clears failures after a successful login", () => {
    const limiter = new LoginAttemptLimiter(3);
    limiter.registerFailure("u");
    limiter.reset("u");
    expect(limiter.registerFailure("u")).toBe(2);
  });
});

describe("languageFromTelegram", () => {
  it("maps Telegram language codes to supported languages", () => {
    expect(languageFromTelegram("uk")).toBe("uk");
    expect(languageFromTelegram("ru")).toBe("ru");
    expect(languageFromTelegram("en-US")).toBe("en");
    expect(languageFromTelegram("de")).toBe("en");
    expect(languageFromTelegram(undefined)).toBe("en");
  });
});
