import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().default("dummy_token_for_tests"),
  BOT_PASSWORD: z.string().optional(),
  // Comma-separated Telegram user IDs allowed to use the bot. Empty = anyone (or password-gated).
  ALLOWED_USER_IDS: z
    .string()
    .optional()
    .transform((val) =>
      (val || "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  // Secret used to encrypt stored bank tokens. Empty = auto-generated key file next to the database.
  ENCRYPTION_KEY: z.string().optional(),
  DATABASE_URL: z.string().default("./finance.db"),
  // AI is optional: "false" = built-in templates only. Unset = on when LLM_BASE_URL is set.
  LLM_ENABLED: z
    .string()
    .optional()
    .transform((val) => {
      const normalized = (val || "").trim().toLowerCase();
      if (!normalized) return undefined;
      return !["false", "0", "no", "off"].includes(normalized);
    }),
  LLM_BASE_URL: z.string().default("http://localhost:11434/v1"),
  LLM_API_KEY: z.string().default("ollama"),
  LLM_MODEL: z.string().default("qwen2.5:3b"),
  LLM_TIMEOUT_SECONDS: z
    .string()
    .optional()
    .transform((val) => {
      const seconds = val ? parseFloat(val) : NaN;
      return Number.isFinite(seconds) && seconds > 0 ? seconds : 30;
    }),
  COOLDOWN_MINUTES: z
    .string()
    .optional()
    .transform((val) => (val ? parseFloat(val) : 15)),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
}).transform((e) => ({
  ...e,
  LLM_ENABLED: e.LLM_ENABLED ?? e.LLM_BASE_URL.trim() !== "",
}));

export const env = envSchema.parse(process.env);
export type Env = z.infer<typeof envSchema>;
