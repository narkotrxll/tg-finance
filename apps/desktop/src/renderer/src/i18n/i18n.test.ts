// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "@shared/domain";
import { en } from "./en";
import { i18n, messages } from "./index";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const forms = (text: string) => text.split("|").length;
const source = flatten(en as unknown as Tree);

describe("translations", () => {
  it("registers every language", () => {
    expect(Object.keys(messages).sort()).toEqual([...LANGUAGES].sort());
  });

  for (const language of LANGUAGES) {
    const target = flatten(messages[language] as unknown as Tree);

    it(`${language}: has exactly the English keys`, () => {
      expect([...target.keys()].sort()).toEqual([...source.keys()].sort());
    });

    it(`${language}: keeps every placeholder and plural form`, () => {
      for (const [key, text] of target) {
        const original = source.get(key)!;
        expect(placeholders(text), `${language} ${key}`).toEqual(placeholders(original));
        expect(forms(text), `${language} ${key}`).toBe(forms(original));
        expect(text.trim(), `${language} ${key} is empty`).not.toBe("");
      }
    });
  }

  it("uses the three Slavic plural forms", () => {
    const t = i18n.global.t;
    i18n.global.locale.value = "uk";
    expect([1, 3, 5, 11, 21, 22, 25].map((n) => t("today.days", { n }, n))).toEqual([
      "1 день",
      "3 дні",
      "5 днів",
      "11 днів",
      "21 день",
      "22 дні",
      "25 днів",
    ]);
    i18n.global.locale.value = "en";
    expect(t("today.days", { n: 1 }, 1)).toBe("1 day");
    expect(t("today.days", { n: 4 }, 4)).toBe("4 days");
  });
});
