import { describe, expect, it } from "vitest";
import { resolveLanguage } from "./language";

describe("resolveLanguage", () => {
  it("keeps the saved choice", () => {
    expect(resolveLanguage("en", ["uk-UA"])).toBe("en");
  });

  it("takes the first supported system language", () => {
    expect(resolveLanguage(null, ["de-DE", "ru-RU", "en-US"])).toBe("ru");
    expect(resolveLanguage(null, ["uk"])).toBe("uk");
  });

  it("falls back to Ukrainian", () => {
    expect(resolveLanguage(null, ["de-DE"])).toBe("uk");
    expect(resolveLanguage(null, [])).toBe("uk");
  });
});
