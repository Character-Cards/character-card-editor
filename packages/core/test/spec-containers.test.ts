import { describe, expect, test } from "vitest";
import { liftFile, liftJson, ReadError } from "../src/index.ts";
import { containerCases, type ContainerCase } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

function check(c: ContainerCase): void {
  if (c.reads === null) {
    let threw: unknown;
    try { liftFile(c.bytes, c.file); } catch (e) { threw = e; }
    expect(threw).toBeInstanceOf(ReadError);
    return;
  }
  const lift = liftFile(c.bytes, c.file);
  expect(withoutOwn(lift.doc)).toStrictEqual(withoutOwn(liftJson(c.cards[c.reads]).doc));
  // `via` is the chunk keyword (PNG), the file name (CHARX) or "json" (a JSON file, location "json-file"); the chosen
  // payload's location names it.
  const chosen = lift.source.payloads.find((p) => p.chosen)?.location ?? "";
  expect(chosen === "json-file" ? c.via === "json" : chosen.endsWith(`:${c.via}`)).toBe(true);
}

/** Cases that came with the re-vendor to character-card-specs 7344f8e (its E2a round) and that ccedit does not pass
 * yet. Each is also a known difference in cross-check-known.ts; the task that fixes one removes it from both lists.
 * `test.fails` keeps the list strict: an entry that starts to pass fails. */
const KNOWN_FAILURES = new Set<string>([
  // None: phase 11 Task 2 removed the byte order mark cases (charx-bom-two, json-bom-two, png-bom-two).
  // Phase 18 Task 0 (character-card-specs cbab27a): [§ phase 18 T1] the reference refuses these damaged DEFLATE streams.
  "charx-deflate-bad-nlen", "charx-deflate-incomplete-code", "charx-deflate-length-286",
]);

describe("spec container fixtures (fixtures/spec/containers)", () => {
  const cases = containerCases();
  test("every known failure names a case", () => {
    expect([...KNOWN_FAILURES].filter((n) => !cases.some((c) => c.name === n))).toStrictEqual([]);
  });
  for (const c of cases) {
    (KNOWN_FAILURES.has(c.name) ? test.fails : test)(c.name, () => check(c));
  }
});
