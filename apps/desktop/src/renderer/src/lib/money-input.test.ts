import { describe, expect, it } from "vitest";
import { parseAmountCents } from "./money-input";

describe("parseAmountCents", () => {
  it("reads the ways people type amounts", () => {
    expect(parseAmountCents("48 000")).toBe(48_000_00);
    expect(parseAmountCents("120,5")).toBe(120_50);
    expect(parseAmountCents("99.99")).toBe(99_99);
    expect(parseAmountCents(" 7 ")).toBe(7_00);
  });

  it("refuses what is not a positive amount", () => {
    for (const text of ["", "0", "-5", "1.234", "12a", "1,2,3"]) expect(parseAmountCents(text), text).toBeNull();
  });
});
