// The CHARX asset paths the writer refuses (packages/CHOICES.md, "CHARX, asset paths"): every case of the vendored
// fixtures/spec/write/charx-paths.json. The reserved card file names fold case A-Z only.
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { WriteError } from "../src/errors.ts";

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

/** [§ phase 15 T1] The refused cases ccedit's writer does not refuse yet (character-card-specs 0435b11 added them);
 * Task 1 aligns the writers and empties this list. `test.fails` keeps it strict: a listed case that passes fails. */
const KNOWN_NOT_REFUSED = new Set<string>([
  "C:/x",
  "x.",
  "...",
  "card.json\u0000.png",
  "a\nb.png",
  "a\tb.png",
  "a\u007fb.png",
  "\ufeffcard.json",
  "assets/\ufeffx.png",
  "a\ud800.png",
  "a\udc00.png",
  "assets/\u202egnp.exe",
  "c:evil.png",
  "a/C:/x.png",
  "card.json.",
  "card.json ",
  "Card.Json. . ",
  "card.json::$DATA",
  "a.png:evil.exe",
  "CON",
  "aux.png",
  "a/NUL.txt",
  "com1.txt",
  "a\u0085b.png",
  "a\u202eb.png",
  "a\u200bb.png",
  "\uff0e\uff0e\uff0fx",
  "\uff43\uff41\uff52\uff44.json",
]);

describe("CHARX, asset paths (fixtures/spec/write/charx-paths.json)", () => {
  test("the fixture has its 55 cases", () => expect(CASES).toHaveLength(55));
  test("every known case names a fixture path", () => expect([...KNOWN_NOT_REFUSED].filter((p) => !CASES.some((c) => c.path === p))).toStrictEqual([]));
  for (const c of CASES) {
    (KNOWN_NOT_REFUSED.has(c.path) ? test.fails : test)(`${JSON.stringify(c.path)} ${c.refused ? "is refused" : "is written"}`, () => expect(refuses(c.path)).toBe(c.refused));
  }
});
