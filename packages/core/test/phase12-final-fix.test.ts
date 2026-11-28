import { expect, test } from "vitest";
import { liftFile, liftJson, planCard, writeCard, type JsonObject } from "../src/index.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

const enc = new TextEncoder();
const icons = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: {
  name: "A",
  assets: [
    { type: "icon", uri: "ccdefault:", name: "portrait", ext: "png" },
    { type: "icon", uri: "ccdefault:", name: "portrait-fr", ext: "png", lang: "fr", variant_of: "portrait" },
  ],
} }).doc;

test("1. the main-icon rename is an info change per rename", () => {
  const written = writeCard(icons, { assets: new Map(), image: makePng() }, "png", { target: "v31" });
  const renames = written.changes.filter((c) => c.step === "down.assets" && c.kind === "info");
  expect(renames.map((c) => [c.path, c.before, c.after])).toStrictEqual([
    ["/data/assets/0/name", "portrait", "main"],
    ["/data/assets/1/variant_of", "portrait", "main"],
  ]);
});

test("2. specLosses reach the CardPlan and Written", () => {
  const plan = planCard(icons, { assets: new Map(), image: makePng() }, "png", { target: "v31" });
  const expected = [
    { pointer: "/data/assets/0/name", kind: "changed", rule: expect.any(String) },
    { pointer: "/data/assets/1/variant_of", kind: "changed", rule: expect.any(String) },
  ];
  expect(plan.specLosses).toMatchObject(expected);
  const written = writeCard(icons, { assets: new Map(), image: makePng() }, "png", { target: "v31" });
  expect(written.specLosses).toMatchObject(expected);
  expect(writeCard(icons, { assets: new Map(), image: makePng() }, "png", { target: "v4" }).specLosses).toStrictEqual([]);
});

test("3. a compressed asset chunk stripped from the picture is a loss", () => {
  const keyword = "chara-ext-asset_:extra.png";
  const international = { type: "iTXt", data: new Uint8Array([...enc.encode(keyword), 0, 0, 0, 0, 0, ...enc.encode("aGk=")]) };
  const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "P" } };
  const lifted = liftFile(makePng([cardChunk("ccv3", card), international]), "p.png");
  const written = writeCard(lifted.doc as JsonObject, lifted.binaries, "png", { target: "v4" });
  const lost = written.changes.filter((c) => c.kind === "loss" && c.message.includes(keyword));
  expect(lost).toHaveLength(1);
  expect(lost[0]!.message).toBe(`The iTXt asset chunk ${keyword} in the picture was removed: a PNG is written without its picture's asset chunks.`);
});
