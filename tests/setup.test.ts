import { describe, it, expect } from "vitest";
import dotenv from "dotenv";
import {
  formatEnvValue,
  isValidBotToken,
  isYes,
  parseUserIds,
  renderEnvFile,
} from "../scripts/setup-lib.mjs";

const TOKEN = "123456789:AAEexampleexampleexampleexample12345";

describe("setup wizard helpers", () => {
  it("validates Telegram bot tokens", () => {
    expect(isValidBotToken(TOKEN)).toBe(true);
    expect(isValidBotToken(`  ${TOKEN}  `)).toBe(true);
    expect(isValidBotToken("123456789:short")).toBe(false);
    expect(isValidBotToken("not-a-token")).toBe(false);
    expect(isValidBotToken("")).toBe(false);
  });

  it("parses Telegram user IDs", () => {
    expect(parseUserIds("123456789")).toEqual(["123456789"]);
    expect(parseUserIds("123456789, 987654321;555666")).toEqual(["123456789", "987654321", "555666"]);
    expect(parseUserIds("")).toEqual([]);
    expect(parseUserIds("@username")).toBeNull();
  });

  it("accepts yes in all supported languages", () => {
    for (const answer of ["y", "Yes", "д", "да", "т", "так"]) expect(isYes(answer)).toBe(true);
    for (const answer of ["", "n", "нет", "ні"]) expect(isYes(answer)).toBe(false);
  });

  it("quotes env values so dotenv reads them back exactly", () => {
    const values = ["plain", "with space", "hash # inside", "it's", `quote "and" it's`, "https://openrouter.ai/api/v1"];
    for (const value of values) {
      const parsed = dotenv.parse(`KEY=${formatEnvValue(value)}\n`);
      expect(parsed.KEY).toBe(value);
    }
  });

  it("renders a .env that round-trips through dotenv and keeps previous storage settings", () => {
    const content = renderEnvFile(
      {
        telegramToken: TOKEN,
        allowedUserIds: ["111", "222"],
        botPassword: "p@ss word",
        llm: { enabled: true, baseUrl: "http://ollama:11434/v1", apiKey: "ollama", model: "qwen2.5:3b" },
      },
      { DATABASE_URL: "./finance.db", ENCRYPTION_KEY: "keep-me", COOLDOWN_MINUTES: "5" }
    );
    const env = dotenv.parse(content);

    expect(env.TELEGRAM_BOT_TOKEN).toBe(TOKEN);
    expect(env.ALLOWED_USER_IDS).toBe("111,222");
    expect(env.BOT_PASSWORD).toBe("p@ss word");
    expect(env.DATABASE_URL).toBe("./finance.db");
    expect(env.ENCRYPTION_KEY).toBe("keep-me");
    expect(env.LLM_ENABLED).toBe("true");
    expect(env.LLM_BASE_URL).toBe("http://ollama:11434/v1");
    expect(env.LLM_MODEL).toBe("qwen2.5:3b");
    expect(env.COOLDOWN_MINUTES).toBe("5");
  });

  it("uses safe defaults for a fresh install", () => {
    const env = dotenv.parse(
      renderEnvFile({
        telegramToken: TOKEN,
        allowedUserIds: [],
        botPassword: "",
        llm: { enabled: false, baseUrl: "http://localhost:11434/v1", apiKey: "ollama", model: "qwen2.5:3b" },
      })
    );
    expect(env.DATABASE_URL).toBe("./data/finance.db");
    expect(env.ENCRYPTION_KEY).toBe("");
    expect(env.LLM_ENABLED).toBe("false");
    expect(env.COOLDOWN_MINUTES).toBe("15");
  });
});
