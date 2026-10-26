import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Encryption at rest for third-party secrets (e.g. Monobank personal tokens).
 * AES-256-GCM, stored as "enc:v1:<base64(iv | authTag | ciphertext)>".
 */
const PREFIX = "enc:v1:";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

let activeKey: Buffer | null = null;

export function configureSecretKey(secret: string): void {
  activeKey = createHash("sha256").update(secret, "utf8").digest();
}

export type SecretKeySource = "env" | "file" | "generated";

/**
 * Uses ENCRYPTION_KEY when provided; otherwise reads (or creates on first run)
 * a random key file so that encryption works with zero configuration.
 */
export function initSecretKey(options: { envKey?: string; keyFilePath: string }): SecretKeySource {
  const envKey = options.envKey?.trim();
  if (envKey) {
    configureSecretKey(envKey);
    return "env";
  }

  if (fs.existsSync(options.keyFilePath)) {
    configureSecretKey(fs.readFileSync(options.keyFilePath, "utf8").trim());
    return "file";
  }

  const generated = randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(options.keyFilePath), { recursive: true });
  fs.writeFileSync(options.keyFilePath, generated + "\n", { mode: 0o600 });
  configureSecretKey(generated);
  return "generated";
}

function getKey(): Buffer {
  // Tests and tools that never call initSecretKey get an ephemeral in-memory key.
  if (!activeKey) activeKey = randomBytes(32);
  return activeKey;
}

export function isEncryptedSecret(value: string): boolean {
  return value.startsWith(PREFIX);
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

/**
 * Returns the plaintext. Legacy unencrypted values are passed through unchanged.
 * Returns null when the value was encrypted with a different key.
 */
export function decryptSecret(value: string): string | null {
  return decryptWith(value, getKey());
}

/**
 * Re-encrypts a value written with another installation's key (the contents of its key file)
 * under the active key, e.g. when one database is imported into another. Returns null when
 * that key cannot open the value; plain values are simply encrypted.
 */
export function reencryptSecret(value: string, fromSecret: string): string | null {
  const plain = decryptWith(value, createHash("sha256").update(fromSecret.trim(), "utf8").digest());
  return plain === null ? null : encryptSecret(plain);
}

function decryptWith(value: string, key: Buffer): string | null {
  if (!isEncryptedSecret(value)) return value;
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), "base64");
    const iv = raw.subarray(0, IV_LENGTH);
    const tag = raw.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
    const data = raw.subarray(IV_LENGTH + TAG_LENGTH);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * A stable secret derived from the encryption key (e.g. the hidden path of the Monobank webhook).
 * Changes only when the encryption key changes.
 */
export function deriveSecret(label: string, length = 32): string {
  return createHmac("sha256", getKey()).update(label).digest("hex").slice(0, length);
}
