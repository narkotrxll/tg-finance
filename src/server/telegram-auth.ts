// Mini App sign-in: Telegram signs the launch data (initData) with the bot token,
// so the bot knows who opened the app without any password.
// https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
import { createHmac, timingSafeEqual } from "node:crypto";

export interface TelegramWebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface ValidatedInitData {
  user: TelegramWebAppUser;
  authDate: number;
  startParam: string | null;
}

/** One day: after that the app has to be reopened from Telegram. */
export const INIT_DATA_MAX_AGE_SECONDS = 24 * 60 * 60;

function hmac(key: string | Buffer, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/** The data-check-string: every field except `hash`, sorted, as "key=value" lines. */
function dataCheckString(params: URLSearchParams): string {
  return [...params.entries()]
    .filter(([key]) => key !== "hash")
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("\n");
}

/** Signs launch data like Telegram does (used by tests and local tools). */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const params = new URLSearchParams(fields);
  const secret = hmac("WebAppData", botToken);
  params.set("hash", hmac(secret, dataCheckString(params)).toString("hex"));
  return params.toString();
}

/** Returns the user when the launch data is signed with this bot's token and is fresh; otherwise null. */
export function validateInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = INIT_DATA_MAX_AGE_SECONDS,
  nowMs = Date.now()
): ValidatedInitData | null {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;

  const expected = hmac(hmac("WebAppData", botToken), dataCheckString(params));
  const received = Buffer.from(hash, "hex");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || authDate <= 0) return null;
  if (nowMs / 1000 - authDate > maxAgeSeconds) return null;

  let user: TelegramWebAppUser | null = null;
  try {
    user = JSON.parse(params.get("user") || "null");
  } catch {
    return null;
  }
  if (!user || typeof user.id !== "number") return null;
  return { user, authDate, startParam: params.get("start_param") };
}
