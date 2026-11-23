import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { applyGuesses, liftFile } from "../src/lift/file.ts";
import { ReadError } from "../src/errors.ts";
import { textChunk } from "../src/container/png.ts";
import type { JsonObject } from "../src/json.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const v3 = (data: JsonObject) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", ...data } });

describe("liftFile", () => {
  test("png with two payloads", () => {
    const png = makePng([cardChunk("chara", { spec: "chara_card_v2", data: { name: "old" } }), cardChunk("ccv3", v3({}))]);
    const lifted = liftFile(png, "c.png");
    expect(lifted.kind).toBe("card");
    expect((lifted.doc.data as JsonObject).name).toBe("C");
    expect(lifted.source).toMatchObject({ fileName: "c.png", container: "png", sha256: createHash("sha256").update(png).digest("hex") });
    expect(lifted.source.payloads).toEqual([
      { location: "png-chunk:ccv3", chosen: true, readable: true },
      { location: "png-chunk:chara", chosen: false, readable: true },
    ]);
    expect(lifted.report.changes.some((c) => c.step === "container" && c.kind === "info" && /chara/.test(c.message))).toBe(true);
    expect(lifted.binaries.image).toBeInstanceOf(Uint8Array);
  });
  test("legacy chunk assets become embeded assets", () => {
    const png = makePng([
      cardChunk("ccv3", v3({ assets: [{ type: "emotion", uri: "__asset:smile.png", name: "smile", ext: "png" }] })),
      textChunk("chara-ext-asset_:smile.png", btoa("PIX")),
    ]);
    const lifted = liftFile(png, "c.png");
    const asset = ((lifted.doc.data as JsonObject).assets as JsonObject[])[0]!;
    expect(asset.uri).toBe("embeded://assets/emotion/images/smile.png");
    expect(Object.keys(lifted.binaries.assets)).toEqual(["embeded://assets/emotion/images/smile.png"]);
    expect(lifted.report.changes.filter((c) => c.step === "assets" && c.kind === "mechanical")).toHaveLength(1);
  });
  test("charx keeps its files", () => {
    const zip = zipSync({ "card.json": strToU8(JSON.stringify(v3({}))), "assets/icon/images/main.png": strToU8("P") });
    expect(Object.keys(liftFile(zip, "c.charx").binaries.assets)).toEqual(["embeded://assets/icon/images/main.png"]);
  });
  test("read errors propagate", () => {
    expect(() => liftFile(new TextEncoder().encode('{"hello": 1}'), "x.json")).toThrow(ReadError);
  });
});

test("applyGuesses", () => {
  const lifted = liftFile(new TextEncoder().encode(JSON.stringify(v3({ tags: ["nsfw"] }))), "c.json");
  expect((applyGuesses(lifted.doc, lifted.report, "accept").data as JsonObject).rating).toBe("adult");
  expect("rating" in (applyGuesses(lifted.doc, lifted.report, "reject").data as JsonObject)).toBe(false);
});
