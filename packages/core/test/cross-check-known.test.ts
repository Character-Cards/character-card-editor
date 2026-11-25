// Every known difference names the §1.2 exception it belongs to (phase 11 Task 5), or is an export difference
// ([§ export], phase 12).
import { expect, test } from "vitest";
import { KNOWN, REASON_TAGS } from "./cross-check-known.ts";

test("every known-difference reason starts with a §1.2 exception tag or the export tag", () => {
  const untagged = KNOWN.filter((k) => !REASON_TAGS.some((t) => k.reason.startsWith(t))).map((k) => `${k.input} [${k.aspect}]`);
  expect(untagged).toEqual([]);
});
