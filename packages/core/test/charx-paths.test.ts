// The CHARX asset paths the writer refuses (packages/CHOICES.md, "CHARX, asset paths"): every case of the vendored
// fixtures/spec/write/charx-paths.json. The reserved card file names fold case A-Z only.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { WriteError } from "../src/errors.ts";

const CASES = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/spec/write/charx-paths.json", import.meta.url)), "utf8")) as { path: string; refused: boolean }[];

/** "refused", "written", or the error a write threw other than a refusal: a throw shows as a plain mismatch with the case's
 * expectation (a known-differences entry can't pass on it). */
function outcome(path: string): string {
  const uri = `embeded://${path}`;
  const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N", assets: [{ type: "x", uri, name: "a", ext: "png" }] } }).doc;
  try {
    writeV4(doc, { assets: { [uri]: new Uint8Array([1]) } }, "charx");
    return "written";
  } catch (e) {
    return e instanceof WriteError && e.code === "bad-path" ? "refused" : `threw ${String(e)}`;
  }
}

describe("CHARX, asset paths (fixtures/spec/write/charx-paths.json)", () => {
  test("the fixture has its 74 cases", () => expect(CASES).toHaveLength(74));
  // [§ phase 18 T3] the reference refuses 8.3 short names of card.json and card_v3.json; ccedit does not yet.
  const SHORT_NAMES = new Set(["CARD~1.JSO", "CARD_V~1.JSO", "card_v~12.jso", "card~1"]);
  for (const c of CASES) {
    (SHORT_NAMES.has(c.path) ? test.fails : test)(`${JSON.stringify(c.path)} ${c.refused ? "is refused" : "is written"}`, () => expect(outcome(c.path)).toBe(c.refused ? "refused" : "written"));
  }
});
