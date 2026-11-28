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
 * `test.fails` keeps the list strict: an entry that starts to pass fails. (Phase 11 Task 3 fixed the last ones.) */
const KNOWN_FAILURES = new Set<string>([
  // Phase 15 Task 0 (character-card-specs 0435b11).
  // Phase 19 Task 0 (70658ea), all [§ phase 19 T2]: toV3 fills missing required fields and follows renamed asset names; toV4 reports a
  // `data` that is no object and an asset_info value that replaces an asset's lang or variant_of.
  "appd-v2-asset-names", "appd-v2-asset-names: losses", "appd-v2-missing-fields", "assets-info-replaces: losses", "lorebook-v3-data-wrong-type: losses", "v3-data-wrong-type: losses",
  // Phase 18 Task 0 (cbab27a): Task 2 fixed the five it recorded.
]);
const known = (name: string) => (KNOWN_FAILURES.has(name) ? test.fails : test);

describe("spec conversion fixtures (fixtures/spec/convert)", () => {
  test("every known failure names a case", () => {
    const names = new Set(cases.flatMap((c) => [c.name, `${c.name}: losses`]));
    expect([...KNOWN_FAILURES].filter((n) => !names.has(n))).toStrictEqual([]);
  });
  test("every case directory is covered", () => expect(cases).toHaveLength(65));
  for (const c of cases) {
    known(c.name)(c.name, () => {
      expect(withoutOwn(run(c).doc)).toStrictEqual(c.expected);
    });
    known(`${c.name}: losses`)(`${c.name}: losses`, () => {
      expect(run(c).report.specLosses).toStrictEqual(c.losses);
    });
  }
});
