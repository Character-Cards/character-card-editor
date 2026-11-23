import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { liftJson } from "../src/index.ts";
import { fingerprint } from "../src/text.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const inputs = readdirSync(new URL("inputs/", root)).filter((f) => f.endsWith(".json")).sort();

describe("golden: TS lift equals card_v4.py v3_as_v4", () => {
  test("corpus is complete", () => expect(inputs).toHaveLength(19));
  for (const file of inputs) {
    test(file, () => {
      const { doc } = liftJson(read(`inputs/${file}`), { appendixF: false });
      expect(withoutOwn(doc)).toStrictEqual(read(`expected/${file.replace(/\.json$/, ".v4.json")}`));
    });
  }
});

test("golden: fingerprints", () => {
  for (const [text, fp] of read("expected/fingerprints.json") as [string, string][]) expect(fingerprint(text)).toBe(fp);
});
