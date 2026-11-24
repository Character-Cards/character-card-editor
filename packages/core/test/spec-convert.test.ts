import { describe, expect, test } from "vitest";
import { appendixD, liftJson } from "../src/index.ts";
import { convertCases } from "./helpers/spec-fixtures.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const cases = convertCases();

/** These `appd-*` cases stop at Appendix D: their expected.json is the V3 card. */
const STOPS_AT_APPENDIX_D = new Set(["appd-v1-card", "appd-v1-with-data", "appd-v2-card"]);
const run = (c: { name: string; input: unknown }) =>
  STOPS_AT_APPENDIX_D.has(c.name) ? appendixD(c.input) : liftJson(c.input, { extras: false });

describe("spec conversion fixtures (fixtures/spec/convert)", () => {
  test("every case directory is covered", () => expect(cases).toHaveLength(42));
  for (const c of cases) {
    test(c.name, () => {
      expect(withoutOwn(run(c).doc)).toStrictEqual(c.expected);
    });
    test(`${c.name}: losses`, () => {
      expect(run(c).report.specLosses).toStrictEqual(c.losses);
    });
  }
});
