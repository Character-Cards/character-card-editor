import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { defaultTarget, liftFile, readChunks, readText, writeCard, type Target } from "../src/index.ts";
import { SPEC } from "./helpers/spec-fixtures.ts";

const count = (bytes: Uint8Array, keyword: string): number =>
  readChunks(bytes).filter((c) => readText(c)?.keyword === keyword).length;

describe("a written PNG holds at most one chunk per card keyword", () => {
  for (const name of ["png-two-ccv3", "png-two-chara"]) {
    for (const target of [defaultTarget("png"), "v4+v31", "v4"] as Target[]) {
      test(`${name} to png, target ${target}`, () => {
        const lift = liftFile(new Uint8Array(readFileSync(`${SPEC}containers/${name}.png`)), `${name}.png`);
        const out = writeCard(lift.doc, lift.binaries, "png", { target });
        for (const keyword of ["chara", "ccv3", "ccv4"]) expect(count(out.bytes, keyword)).toBeLessThanOrEqual(1);
        expect(count(out.bytes, "ccv4")).toBe(1);
      });
    }
  }
});
