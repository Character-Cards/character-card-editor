import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { applyGuesses, liftFile } from "../src/lift/file.ts";
import { unpack } from "../src/container/unpack.ts";
import { liftJson } from "../src/lift/lift.ts";
import { ReadError } from "../src/errors.ts";
import { textChunk } from "../src/container/png.ts";
import type { JsonObject } from "../src/json.ts";
import { cardChunk, makePng } from "./helpers/png.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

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
    expect([...lifted.binaries.assets.keys()]).toEqual(["embeded://assets/emotion/images/smile.png"]);
    const mech = lifted.report.changes.filter((c) => c.step === "assets" && c.kind === "mechanical");
    expect(mech).toHaveLength(1);
    expect(mech[0]!.path).toBe("/data/assets/0/uri");
  });
  test.each([
    ["../x", "emotion", "embeded://assets/emotion/images/x"],
    ["a/../../b", "emotion", "embeded://assets/emotion/images/a/b"],
    ["x.png", "../..", "embeded://assets/other/images/x.png"],
    ["..", "emotion", "embeded://assets/emotion/images/asset"],
  ])("untrusted asset path %s / %s is sanitised", (name, type, expected) => {
    const png = makePng([
      cardChunk("ccv3", v3({ assets: [{ type, uri: `__asset:${name}`, name: "n", ext: "png" }] })),
      textChunk(`chara-ext-asset_:${name}`, btoa("PIX")),
    ]);
    const lifted = liftFile(png, "c.png");
    expect(((lifted.doc.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe(expected);
    expect([...lifted.binaries.assets.keys()]).toEqual([expected]);
  });
  test("dangling and duplicate asset references are reported", () => {
    const a = { type: "emotion", uri: "__asset:s.png", name: "s", ext: "png" };
    const png = makePng([
      cardChunk("ccv3", v3({ assets: [a, a, { type: "icon", uri: "__asset:gone.png", name: "g", ext: "png" }] })),
      textChunk("chara-ext-asset_:s.png", btoa("PIX")),
    ]);
    const lifted = liftFile(png, "c.png");
    const infos = lifted.report.changes.filter((c) => c.step === "assets" && c.kind === "info");
    expect(infos.map((c) => c.path)).toEqual(["/data/assets/1/uri", "/data/assets/2/uri"]);
  });
  test("unreadable payloads are reported", () => {
    const png = makePng([cardChunk("ccv3", v3({})), textChunk("chara", "%%%not base64 or json")]);
    const lifted = liftFile(png, "c.png");
    expect(lifted.source.payloads.find((p) => p.location === "png-chunk:chara")?.readable).toBe(false);
    expect(lifted.report.changes.some((c) => c.step === "container" && /chara.*couldn't be read/.test(c.message))).toBe(true);
  });
  test("does not mutate its input", () => {
    const png = makePng([
      cardChunk("ccv3", v3({ assets: [{ type: "emotion", uri: "__asset:smile.png", name: "smile", ext: "png" }] })),
      textChunk("chara-ext-asset_:smile.png", btoa("PIX")),
    ]);
    const before = png.slice();
    const unpacked = unpack(png);
    const json = structuredClone(unpacked.chosen.json);
    liftFile(png, "c.png");
    expect(png).toEqual(before);
    liftJson(unpacked.chosen.json);
    expect(unpacked.chosen.json).toEqual(json);
  });
  test("charx keeps its files", () => {
    const zip = zipSync({ "card.json": strToU8(JSON.stringify(v3({}))), "assets/icon/images/main.png": strToU8("P") });
    expect([...liftFile(zip, "c.charx").binaries.assets.keys()]).toEqual(["embeded://assets/icon/images/main.png"]);
  });
  test("two raw names that sanitise to one file get a de-duplicating suffix", () => {
    const png = makePng([
      cardChunk("ccv3", v3({ assets: [
        { type: "emotion", uri: "__asset:a b.png", name: "1", ext: "png" },
        { type: "emotion", uri: "__asset:a_b.png", name: "2", ext: "png" },
        { type: "emotion", uri: "__asset:a?b.png", name: "3", ext: "png" },
      ] })),
      textChunk("chara-ext-asset_:a b.png", btoa("ONE")),
      textChunk("chara-ext-asset_:a_b.png", btoa("TWO")),
      textChunk("chara-ext-asset_:a?b.png", btoa("THREE")),
    ]);
    const lifted = liftFile(png, "c.png");
    const uris = ((lifted.doc.data as JsonObject).assets as JsonObject[]).map((a) => a.uri);
    expect(uris).toEqual(["embeded://assets/emotion/images/a_b.png", "embeded://assets/emotion/images/a_b-2.png", "embeded://assets/emotion/images/a_b-3.png"]);
    expect(uris.map((u) => new TextDecoder().decode(lifted.binaries.assets.get(u as string)))).toEqual(["ONE", "TWO", "THREE"]);
    const renamed = lifted.report.changes.filter((c) => c.step === "assets" && c.kind === "info" && /already came out as/.test(c.message));
    expect(renamed.map((c) => [c.path, c.after])).toEqual([
      ["/data/assets/1/uri", "embeded://assets/emotion/images/a_b-2.png"],
      ["/data/assets/2/uri", "embeded://assets/emotion/images/a_b-3.png"],
    ]);
  });
  test("a suffix resumes past the names an asset holds literally", () => {
    const png = makePng([
      cardChunk("ccv3", v3({ assets: ["x y.png", "x_y-2.png", "x?y.png", "x!y.png"].map((n, i) => ({ type: "emotion", uri: `__asset:${n}`, name: `${i}`, ext: "png" })) })),
      ...["x y.png", "x_y-2.png", "x?y.png", "x!y.png"].map((n) => textChunk(`chara-ext-asset_:${n}`, btoa(n))),
    ]);
    const lifted = liftFile(png, "c.png");
    const uris = ((lifted.doc.data as JsonObject).assets as JsonObject[]).map((a) => a.uri);
    expect(uris).toEqual(["x_y.png", "x_y-2.png", "x_y-3.png", "x_y-4.png"].map((n) => `embeded://assets/emotion/images/${n}`));
  });
  test("20,000 PNG assets whose names sanitise to one get their suffixes in linear time (final review I3)", { timeout: 120_000 }, () => {
    const unsafe = `!@$^&*()+=,;~[]{}<>|'?%#"`;
    const pngOf = (count: number): Uint8Array => {
      const names: string[] = [];
      for (let i = 0; names.length < count; i++) {
        let s = "";
        for (let n = i, k = 0; k < 4; k++, n = Math.floor(n / unsafe.length)) s += unsafe[n % unsafe.length];
        names.push(`a${s}.png`);
      }
      return makePng([
        cardChunk("ccv3", v3({ assets: names.map((n, i) => ({ type: "emotion", uri: `__asset:${n}`, name: `n${i}`, ext: "png" })) })),
        ...names.map((n) => textChunk(`chara-ext-asset_:${n}`, "UA==")),
      ]);
    };
    const pngs = new Map([5_000, 20_000].map((n) => [n, pngOf(n)]));
    let lifted = liftFile(pngs.get(5_000)!, "c.png", { extras: false });
    // 5,000 against 20,000 is the check (phase 19 final fix wave: a bare 2 s bound failed in full runs at a load of 5
    // to 12); a suffix search from 2 for each name would be quadratic.
    expectCostGrowth("liftFile", (n) => { lifted = liftFile(pngs.get(n)!, "c.png", { extras: false }); }, 5_000);
    const uris = ((lifted.doc.data as JsonObject).assets as JsonObject[]).map((a) => a.uri);
    expect(new Set(uris).size).toBe(20_000);
    expect(uris[0]).toBe("embeded://assets/emotion/images/a____.png");
    expect(uris[19_999]).toBe("embeded://assets/emotion/images/a____-20000.png");
  });
  test("what the picture holds but the lift can't carry is recorded", () => {
    const card = cardChunk("ccv3", v3({}));
    const png = makePng([
      card, card, cardChunk("ccv3", v3({ name: "Other" })),
      textChunk("chara-ext-asset_:bad.png", "%%%"),
      textChunk("chara-ext-asset_:d.png", btoa("A")), textChunk("chara-ext-asset_:d.png", btoa("A")),
      textChunk("chara-ext-asset_:e.png", btoa("A")), textChunk("chara-ext-asset_:e.png", btoa("B")),
    ]);
    const withTail = new Uint8Array([...png, 1, 2, 3]);
    const container = liftFile(withTail, "c.png").report.changes.filter((c) => c.step === "container");
    expect(container.map((c) => [c.kind, c.path, c.message.slice(0, 30)])).toEqual([
      ["loss", "", "The picture has 3 bytes after "],
      ["info", "", "The picture repeats its ccv3 c"],
      ["loss", "", "The picture holds a second, di"],
      ["loss", "", "The legacy asset chunk \"chara-"],
      ["info", "", "The legacy asset chunk \"chara-"],
      ["loss", "", "The legacy asset chunk \"chara-"],
    ]);
    expect(container[3]!.message).toMatch(/bad\.png.*damaged/);
    expect(container[5]!.message).toMatch(/e\.png.*different files/);
    expect(liftFile(png, "c.png").report.changes.filter((c) => c.step === "container" && /after its end/.test(c.message))).toEqual([]);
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

test("applyGuesses throws on a judgement without alternatives", () => {
  const lifted = liftFile(new TextEncoder().encode(JSON.stringify(v3({ tags: ["nsfw"] }))), "c.json");
  const report = { ...lifted.report, changes: [{ id: "bad:1", step: "x", kind: "judgement" as const, path: "", specRef: "", message: "" }] };
  expect(() => applyGuesses(lifted.doc, report as never, "reject")).toThrow(/bad:1/);
});

describe("a PNG whose empty IEND has a wrong checksum", () => {
  test("imports, with an info change saying so", () => {
    const png = makePng([cardChunk("ccv3", { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Viola" } })]);
    png.fill(0, png.length - 4);
    const lifted = liftFile(png, "viola.png");
    expect((lifted.doc.data as { name: string }).name).toBe("Viola");
    expect(lifted.report.changes).toContainEqual(expect.objectContaining({ step: "container", kind: "info",
      message: "The picture's end chunk (IEND) has a wrong checksum. It holds no data, so the card was read anyway." }));
  });
});

describe("a picture with no card", () => {
  const plain = () => makePng();
  test("is no-card and marked as a plain picture", () => {
    let error: unknown;
    try { liftFile(plain(), "joy.png"); } catch (e) { error = e; }
    expect(error).toBeInstanceOf(ReadError);
    expect((error as ReadError).code).toBe("no-card");
    expect((error as ReadError).plainPicture).toBe(true);
  });
  test("one whose card is in a chunk form a reader can't read is not a plain picture", () => {
    const ztxt = { type: "zTXt", data: new Uint8Array([...new TextEncoder().encode("chara"), 0, 0, 1, 2, 3]) };
    let error: unknown;
    try { liftFile(makePng([ztxt]), "odd.png"); } catch (e) { error = e; }
    expect((error as ReadError).code).toBe("no-card");
    expect((error as ReadError).plainPicture).toBe(false);
  });
});
