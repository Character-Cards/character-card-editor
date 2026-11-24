import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fingerprint } from "../src/text.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));

test("golden: fingerprints", () => {
  for (const [text, fp] of read("expected/fingerprints.json") as [string, string][]) expect(fingerprint(text)).toBe(fp);
});
