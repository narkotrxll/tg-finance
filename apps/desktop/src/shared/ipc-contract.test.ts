import { describe, expect, it } from "vitest";
import { EVENT_CHANNEL_NAMES, INVOKE_CHANNEL_NAMES } from "./channels";
import { EVENT_CHANNELS, INVOKE_CHANNELS, invokeContract } from "./ipc-contract";

describe("IPC contract", () => {
  it("lists exactly the same channels as the preload whitelist", () => {
    expect([...INVOKE_CHANNEL_NAMES].sort()).toEqual([...INVOKE_CHANNELS].sort());
    expect([...EVENT_CHANNEL_NAMES].sort()).toEqual([...EVENT_CHANNELS].sort());
  });

  it("rejects malformed input", () => {
    expect(invokeContract["app:openExternal"].input.safeParse("https://evil.example").success).toBe(false);
    expect(invokeContract["settings:update"].input.safeParse({ theme: "pink" }).success).toBe(false);
    expect(invokeContract["settings:update"].input.safeParse({ language: "de" }).success).toBe(false);
    expect(invokeContract["settings:update"].input.safeParse({ token: "x" }).success).toBe(false);
    // The page cannot point the app at another file; only the main process's dialog can.
    expect(invokeContract["settings:update"].input.safeParse({ databasePath: "/etc/passwd" }).success).toBe(false);
  });

  it("checks a new budget", () => {
    const input = invokeContract["setup:createBudget"].input;
    const valid = { monthlyIncomeCents: 40_000_00, payday: { type: "monthly", day: 5 }, currency: "UAH" };
    expect(input.safeParse(valid).success).toBe(true);
    expect(input.safeParse({ ...valid, payday: { type: "last_day" } }).success).toBe(true);
    expect(input.safeParse({ ...valid, monthlyIncomeCents: 0 }).success).toBe(false);
    expect(input.safeParse({ ...valid, monthlyIncomeCents: 12.5 }).success).toBe(false);
    expect(input.safeParse({ ...valid, payday: { type: "monthly", day: 32 } }).success).toBe(false);
    expect(input.safeParse({ ...valid, currency: "RUB" }).success).toBe(false);
  });

  it("accepts channels without input only when nothing is passed", () => {
    expect(invokeContract["budget:summary"].input.safeParse(undefined).success).toBe(true);
    expect(invokeContract["budget:summary"].input.safeParse({ any: 1 }).success).toBe(false);
  });

  it("never fills in settings a patch does not mention", () => {
    expect(invokeContract["settings:update"].input.parse({ theme: "light" })).toEqual({ theme: "light" });
  });

  it("accepts only a token-shaped Monobank token", () => {
    const input = invokeContract["bank:connectMonobank"].input;
    expect(input.parse({ token: "  uAbc_DEF-0123456789xyzXYZ  " })).toEqual({ token: "uAbc_DEF-0123456789xyzXYZ" });
    expect(input.parse({ token: "uAbc_DEF-0123456789xyzXYZ", memberId: "local:1" }).memberId).toBe("local:1");
    for (const bad of ["", "short", "has spaces in the middle of it", "x".repeat(201), "токен0123456789абвгдежз"]) {
      expect(input.safeParse({ token: bad }).success, bad).toBe(false);
    }
    expect(input.safeParse("uAbc_DEF-0123456789xyzXYZ").success).toBe(false);
  });

  it("opens only the known links", () => {
    const input = invokeContract["app:openExternal"].input;
    expect(input.safeParse("monobankApi").success).toBe(true);
    expect(input.safeParse("https://example.com").success).toBe(false);
  });
});
