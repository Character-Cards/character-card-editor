import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import fc from "fast-check";
import { rpackDecode, rpackEncode } from "../src/container/rpack.ts";

const tableFile = new URL("../src/container/rpack-table.json", import.meta.url);
const table = JSON.parse(readFileSync(tableFile, "utf8")) as { encode: number[]; decode: number[] };
const all = Uint8Array.from({ length: 256 }, (_, i) => i);

describe("the RPack table", () => {
  test("is chatbot's clean-room table, byte for byte", () => {
    expect(createHash("sha256").update(readFileSync(tableFile)).digest("hex")).toBe("95420315f65716b6d59ae94feede15776a6a57ac726507598f434635cc263c9c");
  });
  test("is two inverse permutations of 0-255", () => {
    expect(Object.keys(table)).toEqual(["encode", "decode"]);
    expect([...table.encode].sort((a, b) => a - b)).toEqual([...all]);
    expect(table.encode.every((e, n) => table.decode[e] === n)).toBe(true);
  });
  test("has a provenance note beside it", () => {
    const note = readFileSync(new URL("../src/container/rpack-table.md", import.meta.url), "utf8");
    expect(note).toContain("docs/reports/2026-10-29-rpack-cleanroom/");
    expect(note).toContain("GPL-3.0-or-later");
  });
});

describe("rpackEncode / rpackDecode", () => {
  test("each byte goes through the table", () => {
    expect([...rpackEncode(all)]).toEqual(table.encode);
    expect([...rpackDecode(all)]).toEqual(table.decode);
    expect(rpackEncode(new Uint8Array())).toEqual(new Uint8Array());
  });
  test("decode undoes encode, and encode undoes decode", () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 512 }), (bytes) => {
      expect(rpackDecode(rpackEncode(bytes))).toEqual(bytes);
      expect(rpackEncode(rpackDecode(bytes))).toEqual(bytes);
    }));
  });
  test("a subarray is read from its own offset; the input is not changed", () => {
    const backing = Uint8Array.from([9, 8, 7, 6, 5]);
    const part = backing.subarray(1, 4);
    expect([...rpackDecode(part)]).toEqual([8, 7, 6].map((b) => table.decode[b]));
    expect([...backing]).toEqual([9, 8, 7, 6, 5]);
  });
});
