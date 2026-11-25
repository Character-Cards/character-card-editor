import { describe, expect, test } from "vitest";
import { appendixD, liftJson } from "../src/index.ts";
import { convertCases } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const cases = convertCases();

/** An `appd-*` case whose expected.json is a V3 card stops at Appendix D (fixtures/README.md). */
const stopsAtAppendixD = (c: { name: string; expected: unknown }) =>
  c.name.startsWith("appd-") && (c.expected as { spec?: unknown }).spec === "chara_card_v3";
const run = (c: { name: string; input: unknown; expected: unknown }) =>
  stopsAtAppendixD(c) ? appendixD(c.input) : liftJson(c.input, { extras: false });

/** Cases that came with the re-vendor to character-card-specs 7344f8e (its E2a round) and that ccedit does not pass
 * yet. Each is also a known difference in cross-check-known.ts; the task that fixes one removes it from both lists.
 * `test.fails` keeps the list strict: an entry that starts to pass fails. */
const KNOWN_FAILURES = new Set([
  // V2 (Appendix D): a null group_only_greetings is added as [] without a report.
  "appd-v2-group-only-null: losses",
  // Wrong types: a greeting item that is not a string becomes "" in its place; each replaced value is reported.
  "card-wrong-types", "card-wrong-types: losses",
  "card-wrong-types-lists", "card-wrong-types-lists: losses",
  "greetings-keep-place-with-locale", "greetings-keep-place-with-locale: losses",
  // Non-object items: a removed entries item is reported dropped, rule §2.3.
  "entries-non-object-items: losses", "lorebook-v3-wrong-types: losses",
  // Step 1: a wrong-typed entry field set to its default is reported dropped, rule §13.4 step 1.
  "entry-wrong-types: losses", "entry-wrong-types-keys: losses",
]);
const known = (name: string) => (KNOWN_FAILURES.has(name) ? test.fails : test);

describe("spec conversion fixtures (fixtures/spec/convert)", () => {
  test("every known failure names a case", () => {
    const names = new Set(cases.flatMap((c) => [c.name, `${c.name}: losses`]));
    expect([...KNOWN_FAILURES].filter((n) => !names.has(n))).toStrictEqual([]);
  });
  test("every case directory is covered", () => expect(cases).toHaveLength(52));
  for (const c of cases) {
    known(c.name)(c.name, () => {
      expect(withoutOwn(run(c).doc)).toStrictEqual(c.expected);
    });
    known(`${c.name}: losses`)(`${c.name}: losses`, () => {
      expect(run(c).report.specLosses).toStrictEqual(c.losses);
    });
  }
});
