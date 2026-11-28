// Phase 18 Task 5 (design 2.4): the depth of JSON text is measured on the text, before it is parsed, as the reference
// does (packages/CHOICES.md, "Nesting"; RESULT.audit5 M10). A key given twice whose first value nests too deeply is
// refused, though JSON.parse keeps only the last, and the text is refused without building its value.
import { afterEach, describe, expect, test, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
import { ReadError } from "../src/errors.ts";
import { textTooDeep } from "../src/json.ts";
import { liftFile, liftFileItems } from "../src/lift/file.ts";
import { parseRisum } from "../src/container/risum.ts";
import { unpack } from "../src/container/unpack.ts";
import { textChunk } from "../src/container/png.ts";
import { FolderError, packFolder, unpackCard } from "../src/folder/index.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import { writeRisum } from "./helpers/risum.ts";
import { rpackEncode } from "../src/container/rpack.ts";

const code = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof ReadError ? `${e.code}: ${e.message}` : `other: ${String(e)}`;
  }
  return "none";
};
const deep = (n: number) => `${"[".repeat(n)}${"]".repeat(n)}`;
/** A card whose `x` is given twice: first nested `n` levels in the text, then 1. The parsed value is shallow. */
const twice = (n: number) => `{"spec":"chara_card_v3","spec_version":"3.0","data":{"name":"D","extensions":{"x":${deep(n)},"x":1}}}`;
const message = /^bad-json: .*nested deeper than 1000 levels/;

describe("textTooDeep, as the reference's (a table made with the Python core's text_too_deep)", () => {
  const TABLE: [string, number, boolean][] = [
    ["\"[[", 1, false], ["[\"[[", 1, false], ["\"[[\" [", 1, false], ["\"\\\"[[", 1, false], ["\"\\\\\"[[", 1, true],
    ["\"a\"[[", 1, true], ["\"a\\", 0, false], ["[[\" [", 1, true], ["\\\"[[", 1, false], ["[\"]]\" [", 1, true],
    ["\"\\", 0, false], ["\"\"\"[[", 1, false], ["[\"\"\"[[", 1, false], ["\"a\" \"[[", 1, false], ["\"\\\"\" [[", 1, true],
    ["[ \"\\\\\" [", 1, true], ["[ \"\\\\\\\" [", 1, false], ["\"x\\\\\\\"", 0, false], ["{\"a\":\"[[[\"}", 1, false],
    ["{\"a\":\"\\\"[[\"}", 1, false], ["[[]]", 1, true], ["[[]]", 2, false], ["{\"a\":[{\"b\":[]}]}", 3, true],
    ["{\"a\":[{\"b\":[]}]}", 4, false], ["}}}[[", 1, false], ["][ [", 1, false], ["a{aa]]{a{\\", 1, false],
    ["}{a\\\"][\\\"{", 0, false], ["]}}{}\\{\"a", 0, false], ["\"\\\\", 0, false], ["[]{a\\{\\}[]", 0, true], ["]}[]", 0, false],
    ["[a\\{[\"\"", 0, true], ["\"a[]\"\"a}\"", 1, false], ["\"]]}]]", 0, false], ["a}[[\"[", 2, false], ["]a\"", 1, false],
    ["}\"\"\"]a", 3, false], ["}{\\]{", 1, false], ["]}]\"]", 3, false], ["\"[aa{[", 0, false], ["\\]a{}{", 0, false],
    ["\\\\]", 2, false], ["a{[", 2, false], ["\"\"\"\\{}\\\"{", 2, false], ["{]\\{]a{\\", 3, false], ["}\\[\\a", 1, false],
    ["\\}}{\\}", 3, false], ["{\"]\"\"\"\"{[\\", 3, false], ["]a{][{\\", 0, true], ["\\]{}a", 0, false], ["\\\\}\"\"[]", 3, false],
  ];
  TABLE.forEach(([text, max, expected], i) => test(`${i}: ${JSON.stringify(text)} / ${max}`, () => expect(textTooDeep(text, max)).toBe(expected)));
  test("the default limit is 1,000 levels; linear on many unterminated quotes", () => {
    expect(textTooDeep(deep(1000))).toBe(false);
    expect(textTooDeep(deep(1001))).toBe(true);
    expect(textTooDeep('"'.repeat(1_000_000))).toBe(false);
    expect(textTooDeep('"['.repeat(600_000))).toBe(true);
  });
});

describe("a key given twice whose first value nests too deeply is refused wherever ccedit parses card text", () => {
  test("its parsed value is shallow", () => {
    expect(JSON.parse(twice(5000)).data.extensions.x).toBe(1);
  });
  test("a JSON file, a PNG card chunk, a CHARX card file", () => {
    expect(code(() => liftFile(strToU8(twice(5000)), "d.json"))).toMatch(message);
    expect(code(() => unpack(makePng([cardChunk("ccv3", JSON.parse(twice(1)))])))).toBe("none");
    expect(code(() => unpack(makePng([textChunk("ccv3", strToU8(twice(5000)).toBase64())])))).toMatch(message);
    expect(code(() => liftFile(zipSync({ "card.json": strToU8(twice(5000)) }), "d.charx"))).toMatch(message);
  });
  test("a Voxta member, a .risum module", () => {
    const character = `{"$type":"character","Id":"c","Name":"C","X":${deep(5000)},"X":1}`;
    expect(code(() => liftFileItems(zipSync({ "Characters/c/character.json": strToU8(character) }), "p.zip"))).toMatch(message);
    const bytes = writeRisum({ name: "m" });
    // The module's text with a first `pad` key nested too deeply, rpack-encoded as the writer does.
    const packed = rpackEncode(strToU8(`{"pad":${deep(5000)},"pad":1,"module":{"name":"m"},"type":"risuModule"}`));
    const risum = new Uint8Array(6 + packed.length + 1);
    risum.set([111, 0]);
    new DataView(risum.buffer).setUint32(2, packed.length, true);
    risum.set(packed, 6);
    expect(code(() => parseRisum(bytes))).toBe("none");
    expect(code(() => parseRisum(risum))).toMatch(message);
  });
  test("a folder's JSON file is reported, not parsed", () => {
    const files = unpackCard({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "D", extensions: {} } } as never, "card", { assets: new Map() }, { container: "json" });
    const path = [...files.keys()].find((p) => p.endsWith(".json") && !p.includes("ccedit-folder"))!;
    const text = new TextDecoder().decode(files.get(path)!);
    files.set(path, strToU8(text.replace(/^\{/, `{"pad":${deep(5000)},"pad":1,`)));
    let problems: { path: string; code: string; message: string }[] = [];
    try { packFolder(files); } catch (e) { if (e instanceof FolderError) problems = e.problems; else throw e; }
    expect(problems).toEqual([{ path, code: "not-json", message: `${path} is nested deeper than 1000 levels.` }]);
  });
});

describe("deep text is refused before it is parsed", () => {
  afterEach(() => vi.restoreAllMocks());
  test("JSON.parse is not called for a JSON file nested 5,000 levels", () => {
    const spy = vi.spyOn(JSON, "parse");
    expect(code(() => unpack(strToU8(twice(5000))))).toMatch(message);
    expect(spy).not.toHaveBeenCalled();
  });
});
