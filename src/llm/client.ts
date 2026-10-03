import OpenAI from "openai";
import { env } from "../config/env.js";

export const LLM_MODEL = env.LLM_MODEL;
export const LLM_ENABLED = env.LLM_ENABLED;

export const llmClient = new OpenAI({
  baseURL: env.LLM_BASE_URL || undefined,
  apiKey: env.LLM_API_KEY || "none",
  timeout: env.LLM_TIMEOUT_SECONDS * 1000,
  maxRetries: 1,
});

/**
 * After a failed call the LLM is skipped for `pauseMs`, so an offline model
 * does not slow down every message; built-in templates answer instead.
 */
export class LlmCircuit {
  private pausedUntil = 0;
  private inOutage = false;

  constructor(
    private readonly pauseMs = 60_000,
    private readonly now: () => number = () => Date.now()
  ) {}

  public canCall(): boolean {
    return this.now() >= this.pausedUntil;
  }

  /** Returns true when this failure starts a new outage (worth logging once). */
  public recordFailure(): boolean {
    this.pausedUntil = this.now() + this.pauseMs;
    const isNewOutage = !this.inOutage;
    this.inOutage = true;
    return isNewOutage;
  }

  /** Returns true when this success ends an outage. */
  public recordSuccess(): boolean {
    const recovered = this.inOutage;
    this.inOutage = false;
    this.pausedUntil = 0;
    return recovered;
  }
}

const circuit = new LlmCircuit();

export interface LlmChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Single entry point for chat completions. Returns null when AI is disabled,
 * temporarily paused after a failure, or the call fails — callers fall back to templates.
 */
export async function completeChat(
  label: string,
  options: { messages: LlmChatMessage[]; temperature?: number; maxTokens?: number; json?: boolean }
): Promise<string | null> {
  if (!LLM_ENABLED || !circuit.canCall()) return null;

  try {
    const response = await llmClient.chat.completions.create({
      model: LLM_MODEL,
      messages: options.messages,
      temperature: options.temperature,
      max_tokens: options.maxTokens,
      response_format: options.json ? { type: "json_object" } : undefined,
      stream: false,
    });
    if (circuit.recordSuccess()) {
      console.log("🤖 [LLM] Connection restored.");
    }
    return response.choices[0]?.message?.content?.trim() || null;
  } catch (error: any) {
    if (circuit.recordFailure()) {
      console.warn(
        `⚠️  [LLM] ${label} failed: ${error?.message || error}. ` +
          `Using built-in templates, will retry in 60s.`
      );
    }
    return null;
  }
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal", "ollama"]);

/** True when the LLM runs on this machine or in the local network (data does not leave it). */
export function isLocalLlmUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return (
      LOCAL_HOSTS.has(host) ||
      host.endsWith(".local") ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
    );
  } catch {
    return false;
  }
}

/**
 * Startup diagnostics: prints whether AI is on, where it points, and whether the model is available.
 * Never throws — the bot works without an LLM.
 */
export async function checkLlmConnection(): Promise<void> {
  if (!LLM_ENABLED) {
    console.log("🤖 AI: off — built-in parser and templates are used (set LLM_ENABLED=true to turn it on).");
    return;
  }

  const base = env.LLM_BASE_URL.replace(/\/+$/, "");
  console.log(`🤖 AI: model "${LLM_MODEL}" via ${base}`);
  if (!isLocalLlmUrl(base)) {
    console.log("   ℹ️  Remote AI service: purchase descriptions and budget figures are sent to it.");
  }

  try {
    const res = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${env.LLM_API_KEY}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.warn(
        `   ⚠️  AI server answered HTTP ${res.status}. Check LLM_BASE_URL and LLM_API_KEY — ` +
          "until then the bot uses built-in templates."
      );
      return;
    }

    const body = (await res.json()) as { data?: { id: string }[] };
    const ids = (body.data || []).map((m) => m.id);
    const hasModel = ids.some((id) => id === LLM_MODEL || id === `${LLM_MODEL}:latest`);
    if (ids.length > 0 && !hasModel) {
      const hint = base.includes(":11434") ? ` Download it with: ollama pull ${LLM_MODEL}` : "";
      console.warn(`   ⚠️  Model "${LLM_MODEL}" was not found on the AI server.${hint}`);
      return;
    }
    console.log("   ✅ AI server is reachable.");
  } catch (error: any) {
    console.warn(
      `   ⚠️  AI server is not reachable (${error?.message || error}).\n` +
        "      The bot works without it. Start the server or set LLM_ENABLED=false to hide this warning."
    );
  }
}
