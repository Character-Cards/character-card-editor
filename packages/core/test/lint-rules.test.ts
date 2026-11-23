import { expect, test } from "vitest";
import { readdirSync } from "node:fs";
import { RULES } from "../src/validate/index.ts";
import type { LintRule } from "../src/validate/rule.ts";

const dir = new URL("../src/validate/rules/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".ts")).sort();

test("one file per rule under validate/rules/, each registered in RULES", async () => {
  expect(files.map((f) => f.replace(/\.ts$/, ""))).toEqual(RULES.map((r) => r.id).sort());
  for (const file of files) {
    const mod = (await import(new URL(file, dir).href)) as Record<string, LintRule>;
    const rules = Object.values(mod);
    expect(rules.map((r) => r.id), file).toEqual([file.replace(/\.ts$/, "")]);
    expect(RULES).toContain(rules[0]);
  }
});

test("rule ids are unique", () => {
  expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
});
