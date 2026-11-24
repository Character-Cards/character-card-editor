import { describe, expect, test } from "vitest";
import { liftJson } from "../src/index.ts";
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
  "v31-pov-tags-without-user-pov",
  "v31-talkativeness-clamp",
]);

const cases = convertCases();

describe("spec conversion fixtures (fixtures/spec/convert)", () => {
  test("every case directory is covered", () => expect(cases).toHaveLength(39));
  for (const c of cases) {
    if (c.name.startsWith("appd-")) {
      test.skip(`${c.name} (appendixD lands in Task 1)`, () => {});
      continue;
    }
    (KNOWN_OUTPUT_FAILURES.has(c.name) ? test.fails : test)(c.name, () => {
      const { doc } = liftJson(c.input, { appendixF: false });
      expect(withoutOwn(doc)).toStrictEqual(c.expected);
    });
  }
});
