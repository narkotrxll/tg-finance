import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DialogueManager } from "../src/llm/session.js";

describe("DialogueManager (Session Context & Inactivity Expiry)", () => {
  let manager: DialogueManager;

  beforeEach(() => {
    vi.useFakeTimers();
    manager = new DialogueManager(5); // 5 minutes TTL
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should initialize an empty session and report inactive", () => {
    expect(manager.hasActiveSession("user_123")).toBe(false);
    expect(manager.getHistory("user_123")).toEqual([]);
  });

  it("should create and update active session upon adding messages", () => {
    manager.addMessage("user_123", "user", "Что если взять ecoflow в кредит?");
    manager.addMessage("user_123", "assistant", "Рассмотри влияние на твой бюджет...");

    expect(manager.hasActiveSession("user_123")).toBe(true);
    const history = manager.getHistory("user_123");
    expect(history.length).toBe(2);
    expect(history[0]).toEqual({ role: "user", content: "Что если взять ecoflow в кредит?" });
    expect(history[1]).toEqual({ role: "assistant", content: "Рассмотри влияние на твой бюджет..." });
  });

  it("should expire session after 5 minutes of inactivity", () => {
    manager.addMessage("user_123", "user", "Что если взять ecoflow?");
    manager.addMessage("user_123", "assistant", "Совет...");

    expect(manager.hasActiveSession("user_123")).toBe(true);

    // Advance 4 minutes (still active)
    vi.advanceTimersByTime(4 * 60 * 1000);
    expect(manager.hasActiveSession("user_123")).toBe(true);

    // Advance another 1 minute and 1 second (total > 5 minutes)
    vi.advanceTimersByTime(61 * 1000);
    expect(manager.hasActiveSession("user_123")).toBe(false);
    expect(manager.getHistory("user_123")).toEqual([]);
  });

  it("should extend inactivity timer when a new message is added within 5 minutes", () => {
    manager.addMessage("user_123", "user", "Вопрос 1");
    manager.addMessage("user_123", "assistant", "Ответ 1");

    // Advance 4 minutes
    vi.advanceTimersByTime(4 * 60 * 1000);
    expect(manager.hasActiveSession("user_123")).toBe(true);

    // User asks follow-up at minute 4
    manager.addMessage("user_123", "user", "Ну то есть ты одобряешь?");
    manager.addMessage("user_123", "assistant", "Давайте разберем...");

    // Advance another 4 minutes (8 minutes from start, but only 4 min from last message)
    vi.advanceTimersByTime(4 * 60 * 1000);
    expect(manager.hasActiveSession("user_123")).toBe(true);
    expect(manager.getHistory("user_123").length).toBe(4);

    // Advance 1 min 1 sec more -> now 5 min 1 sec after last message -> expires
    vi.advanceTimersByTime(61 * 1000);
    expect(manager.hasActiveSession("user_123")).toBe(false);
  });

  it("should immediately clear session upon clearSession call (e.g. menu switch or cancel)", () => {
    manager.addMessage("user_123", "user", "Что если взять кредит?");
    expect(manager.hasActiveSession("user_123")).toBe(true);

    // User clicks menu button
    manager.clearSession("user_123");
    expect(manager.hasActiveSession("user_123")).toBe(false);
    expect(manager.getHistory("user_123")).toEqual([]);
  });

  it("should cap message history at 10 items to prevent token overflow", () => {
    for (let i = 1; i <= 8; i++) {
      manager.addMessage("user_123", "user", `Вопрос ${i}`);
      manager.addMessage("user_123", "assistant", `Ответ ${i}`);
    }

    const history = manager.getHistory("user_123");
    expect(history.length).toBe(10); // 10 most recent
    expect(history[history.length - 2]).toEqual({ role: "user", content: "Вопрос 8" });
    expect(history[history.length - 1]).toEqual({ role: "assistant", content: "Ответ 8" });
  });
});
