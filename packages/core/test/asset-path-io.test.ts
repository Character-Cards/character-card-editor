import { describe, expect, test } from "vitest";
import { zipSync } from "fflate";
import { unpack } from "../src/container/unpack.ts";
import { textChunk } from "../src/container/png.ts";
import { v4AsV3 } from "../src/down/down.ts";
import { liftJson } from "../src/lift/lift.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

describe("reading keeps an unsafe asset and notes it", () => {
  const json = new TextEncoder().encode(JSON.stringify({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N" } }));
  test("a CHARX member", () => {
    const u = unpack(zipSync({ "card.json": json, "a/..b.png": new Uint8Array([1]), "C:x.png": new Uint8Array([2]), "x.png": new Uint8Array([3]), "X.png": new Uint8Array([4]) }));
    expect([...u.binaries.assets.keys()]).toContain("embeded://C:x.png");
    const notes = u.notes.filter((n) => n.kind === "info").map((n) => n.message);
    expect(notes.some((m) => m.includes('"C:x.png"'))).toBe(true);
    expect(notes.some((m) => m.includes('"X.png"'))).toBe(true);
    expect(notes.some((m) => m.includes("a/..b.png"))).toBe(false);
  });
  test("a PNG asset chunk", () => {
    const png = makePng([cardChunk("ccv3", { spec: "chara_card_v3", spec_version: "3.0", data: { name: "N" } }), textChunk("chara-ext-asset_:../x.png", "AQ==")]);
    const u = unpack(png);
    expect(u.binaries.assets.get("__asset:../x.png")).toBeDefined();
    expect(u.notes.some((n) => n.kind === "info" && n.message.includes('"../x.png"'))).toBe(true);
  });
});

test("export step 10 skips an unsafe asset and reports it dropped", () => {
  const assets = ["embeded://ok.png", "embeded://../x.png"].map((uri, i) => ({ type: "x", uri, name: `a${i}`, ext: "png" }));
  const doc = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N", assets } }).doc;
  const out = v4AsV3(doc, "card");
  expect((out.doc.data as { assets: unknown[] }).assets).toHaveLength(1);
  expect(out.specLosses.some((l) => l.pointer === "/data/assets/1" && l.kind === "dropped")).toBe(true);
});
