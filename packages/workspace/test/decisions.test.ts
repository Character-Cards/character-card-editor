import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { canonicalJson, decisionKey } from "../src/decisions.ts";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, stCard } from "./fixtures.ts";

const hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

describe("canonicalJson", () => {
  test("sorts keys at every depth and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { c: 2, b: "x y" }], a: null } })).toBe('{"a":{"a":null,"d":[1,{"b":"x y","c":2}]},"b":1}');
    expect(canonicalJson("é\n")).toBe('"é\\n"');
    expect(canonicalJson([])).toBe("[]");
  });
});

test("decisionKey = step + path + sha256(canonical JSON of before)", () => {
  expect(decisionKey({ step: "s", path: "/data/x", before: { b: 2, a: 1 } })).toBe(`s/data/x${hex('{"a":1,"b":2}')}`);
  expect(decisionKey({ step: "s", path: "/p", before: undefined })).toBe(`s/p${hex("")}`);
});

test("decisionsFile lists the decisions made, keyed", async () => {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([jsonFile("c.json", stCard())]);
  const empty = JSON.parse(new TextDecoder().decode(await ws.decisionsFile("id-1")));
  expect(empty).toEqual({ tool: "ccedit", version: 1, decisions: {} });
  await ws.reject("id-1", "tags-rating:/data/rating");
  await ws.editDecision("id-1", "appendix-f.sillytavern-entry:/data/character_book/entries/1", "two");
  const file = JSON.parse(new TextDecoder().decode(await ws.decisionsFile("id-1")));
  expect(file).toEqual({
    tool: "ccedit",
    version: 1,
    decisions: {
      [`tags-rating/data/rating${hex("")}`]: { kind: "reject" },
      [`appendix-f.sillytavern-entry/data/character_book/entries/1${hex('"two"')}`]: { kind: "edit", value: "two" },
    },
  });
});
