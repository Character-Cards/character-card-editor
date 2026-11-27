// The CHARX asset paths the writer refuses (packages/CHOICES.md, "CHARX, asset paths"): every case of the vendored
// fixtures/spec/write/charx-paths.json. The reserved card file names fold case A-Z only.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { WriteError } from "../src/errors.ts";
import { KNOWN_UNREFUSED_PATHS } from "./helpers/charx-paths-known.ts";

const CASES = JSON.parse(readFileSync(fileURLToPath(new URL("../../../fixtures/spec/write/charx-paths.json", import.meta.url)), "utf8")) as { path: string; refused: boolean }[];

function refuses(path: string): boolean {
  const uri = `embeded://${path}`;
  const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N", assets: [{ type: "x", uri, name: "a", ext: "png" }] } }).doc;
  try {
    writeV4(doc, { assets: { [uri]: new Uint8Array([1]) } }, "charx");
    return false;
  } catch (e) {
    if (e instanceof WriteError && e.code === "bad-path") return true;
    throw e;
  }
}

describe("CHARX, asset paths (fixtures/spec/write/charx-paths.json)", () => {
  test("the fixture has its 67 cases", () => expect(CASES).toHaveLength(67));
  for (const c of CASES) {
    (KNOWN_UNREFUSED_PATHS.has(c.path) ? test.fails : test)(`${JSON.stringify(c.path)} ${c.refused ? "is refused" : "is written"}`, () => expect(refuses(c.path)).toBe(c.refused));
  }
});
