import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fingerprint } from "../src/text.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));

test("golden: fingerprints", () => {
  for (const [text, fp] of read("expected/fingerprints.json") as [string, string][]) expect(fingerprint(text)).toBe(fp);
});

test("a long run of spaces and tabs that does not end a line is fingerprinted in linear time", () => {
  // `/[ \t]+$/` retries at every space of a run not at the line end: 200 KB of spaces then a letter took ~14 s.
  const started = performance.now();
  fingerprint(`${" \t".repeat(500_000)}x\nend`);
  expect(performance.now() - started).toBeLessThan(1000);
  // Same result as before for ordinary text: trailing spaces and tabs at each line end are removed.
  expect(fingerprint("a \t\nb  ")).toBe(fingerprint("a\nb"));
  expect(fingerprint(" a")).not.toBe(fingerprint("a"));
});
