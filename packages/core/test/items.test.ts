import { describe, expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { liftFile, liftFileItems } from "../src/lift/file.ts";
import { unpack, unpackItems, type UnpackedItem } from "../src/container/unpack.ts";
import { ReadError } from "../src/errors.ts";
import type { JsonObject } from "../src/json.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

// No production source holds several items before Task 3 (Voxta); this file swaps in a fake two-item unpackItems
// where a test asks for one, and uses the real one everywhere else.
vi.mock("../src/container/unpack.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/container/unpack.ts")>();
  return { ...real, unpackItems: vi.fn(real.unpackItems) };
});

const enc = (s: string) => new TextEncoder().encode(s);
const card = (name: string) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name } });
const json = enc(JSON.stringify(card("Solo")));
const png = makePng([cardChunk("ccv3", card("Pic"))]);
const charx = zipSync({ "card.json": strToU8(JSON.stringify(card("Zip"))), "assets/icon/images/a.png": strToU8("PIX") });

/** Two items in one file, as Task 3's Voxta package will give. */
function twoItems(): UnpackedItem[] {
  const item = (name: string, id: string): UnpackedItem => {
    const payload = { location: { kind: "json-file" as const }, json: card(name) };
    return { container: "json", payloads: [payload], chosen: payload, binaries: { assets: new Map(Object.entries({ [`embeded://${id}.png`]: strToU8(id) })) }, notes: [], item: { id, label: name } };
  };
  return [item("First", "id-1"), item("Second", "id-2")];
}

describe("unpackItems", () => {
  test.each([["json", json], ["png", png], ["charx", charx]] as const)("a single-item %s file is one item, null", (_, bytes) => {
    expect(unpackItems(bytes)).toEqual([{ ...unpack(bytes), item: null }]);
  });
  test("errors are unpack's", () => {
    expect(() => unpackItems(enc("{nope"))).toThrow(ReadError);
  });
});

describe("liftFileItems", () => {
  test.each([["json", json, "c.json"], ["png", png, "c.png"], ["charx", charx, "c.charx"]] as const)("a single-item %s file: liftFile's result, item null", (_, bytes, name) => {
    expect(liftFileItems(bytes, name)).toEqual([{ ...liftFile(bytes, name), item: null }]);
  });
  test("liftFile's result has no item key", () => {
    expect("item" in liftFile(json, "c.json")).toBe(false);
  });
  test("options reach every item (extras, maxExpanded)", () => {
    const tagged = enc(JSON.stringify({ spec: "chara_card_v2", data: { name: "T", tags: ["nsfw"] } }));
    expect(liftFileItems(tagged, "t.json", { extras: false })[0]!.doc).toEqual(liftFile(tagged, "t.json", { extras: false }).doc);
    expect(() => liftFileItems(charx, "c.charx", { maxExpanded: 1 })).toThrow(/expands to more than the limit/);
  });
  test("a multi-item file: one lifted item per item, each with its ref, binaries and the whole file's source", () => {
    vi.mocked(unpackItems).mockImplementationOnce(twoItems);
    const bytes = enc("two items");
    const items = liftFileItems(bytes, "pack.zip");
    expect(items.map((i) => [i.item, (i.doc.data as JsonObject).name, [...i.binaries.assets.keys()]])).toEqual([
      [{ id: "id-1", label: "First" }, "First", ["embeded://id-1.png"]],
      [{ id: "id-2", label: "Second" }, "Second", ["embeded://id-2.png"]],
    ]);
    const sha = createHash("sha256").update(bytes).digest("hex");
    for (const i of items) expect(i.source).toEqual({ fileName: "pack.zip", sha256: sha, container: "json", payloads: [{ location: "json-file", chosen: true, readable: true }] });
  });
  test("liftFile refuses a multi-item file, naming liftFileItems", () => {
    vi.mocked(unpackItems).mockImplementationOnce(twoItems);
    let error: unknown;
    try {
      liftFile(enc("two items"), "pack.zip");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ReadError);
    expect(error).toMatchObject({ code: "multiple", message: "This file holds 2 items; import it with liftFileItems" });
  });
});
