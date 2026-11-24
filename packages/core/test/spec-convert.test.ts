import { describe, expect, test } from "vitest";
import { appendixD, liftJson } from "../src/index.ts";
import { convertCases } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

/** Cases whose output differs from the spec's expected.json today. A case that starts passing fails its test.fails
 * until it is removed here. */
const KNOWN_OUTPUT_FAILURES = new Set<string>([
  "entry-decorator-run",
  "entry-end-priority",
  "entry-ids",
  "entry-locales",
  "entry-position",
  "entry-regex-plain-keys",
  "entry-selective-author-lines",
  "entry-selective-logic",
  "entry-st-author-wins",
  "entry-st-settings",
  "lorebook-v3-file",
  "st-shaped-card",
  "v31-depth-prompt-fraction",
  "v31-depth-prompt-negative",
  "v31-nulls-in-keys",
  "v31-talkativeness-clamp",
]);

/** Cases whose loss report differs from the spec's losses.json today (same rule as above). */
const KNOWN_LOSS_FAILURES = new Set<string>([
  "assets-risu-asset",
  "cnm-card-with-locales",
  "cnm-language-key-differs",
  "entry-end-priority",
  "entry-locales",
  "entry-position",
  "entry-regex-plain-keys",
  "entry-selective-author-lines",
  "entry-selective-logic",
  "entry-st-author-wins",
  "entry-st-settings",
  "st-shaped-card",
  "v31-depth-prompt-fraction",
  "v31-nsfw-tag",
  "v31-pov-tags-any-alone",
  "v31-pov-tags-differ",
  "v31-pov-tags-nonbinary-stays",
]);

const cases = convertCases();

/** These `appd-*` cases stop at Appendix D: their expected.json is the V3 card. */
const STOPS_AT_APPENDIX_D = new Set(["appd-v1-card", "appd-v1-with-data", "appd-v2-card"]);
const run = (c: { name: string; input: unknown }) =>
  STOPS_AT_APPENDIX_D.has(c.name) ? appendixD(c.input) : liftJson(c.input, { extras: false });

describe("spec conversion fixtures (fixtures/spec/convert)", () => {
  test("every case directory is covered", () => expect(cases).toHaveLength(39));
  for (const c of cases) {
    (KNOWN_OUTPUT_FAILURES.has(c.name) ? test.fails : test)(c.name, () => {
      expect(withoutOwn(run(c).doc)).toStrictEqual(c.expected);
    });
    (KNOWN_LOSS_FAILURES.has(c.name) ? test.fails : test)(`${c.name}: losses`, () => {
      expect(run(c).report.specLosses).toStrictEqual(c.losses);
    });
  }
});
