import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";

const lift = (uris: string[]) =>
  liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "N", assets: uris.map((uri, i) => ({ type: "x", uri, name: `a${i}`, ext: "png" })) } });

describe("lift notes an asset uri the writers refuse", () => {
  test("keeps the asset and its uri, and adds an info note naming the pointer", () => {
    const r = lift(["embeded://ok.png", "embeded://../x.png", "EMBEDED:x"]);
    const assets = (r.doc.data as { assets: { uri: string }[] }).assets;
    expect(assets.map((a) => a.uri)).toStrictEqual(["embeded://ok.png", "embeded://../x.png", "EMBEDED:x"]);
    const notes = r.report.changes.filter((c) => c.kind === "info" && c.step === "lift.assets");
    expect(notes.map((n) => n.path)).toStrictEqual(["/data/assets/1/uri", "/data/assets/2/uri"]);
    expect(notes[0]!.message).toContain("embeded://../x.png");
  });
  test("a safe card gets no note", () => {
    expect(lift(["embeded://ok.png"]).report.changes.filter((c) => c.step === "lift.assets")).toStrictEqual([]);
  });
});
