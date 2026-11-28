import { describe, expect, test } from "vitest";
import { baseNameFor } from "../src/names.ts";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { restoreKeptV4 } from "../src/lift/kept-v4.ts";
import { Recorder } from "../src/recorder.ts";
import { writeCard } from "../src/write/write.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { FOLDER_META, FolderError, packFolder, unpackCard, type FolderFiles, type FolderProblem } from "../src/folder/index.ts";
import type { NameMap } from "../src/name-map.ts";
import { makePng } from "./helpers/png.ts";
import { book, card, entry, found, scanned, TEXT_CAP, withEntries } from "./helpers/lint.ts";
import { expectCostGrowth } from "./helpers/cost.ts";

/** The most repeats of `unit` (a multiple of 4) the rule still checks: it skips a text over 200,000 characters, so a
 * longer input timed nothing (several did before the phase 19 final fix wave). */
const checkedRepeats = (unit: string): number => Math.floor(TEXT_CAP / unit.length / 4) * 4;

// Phase 8 §4.1, the core backlog.

describe("1. baseNameFor keeps a letter and its combining marks together", () => {
  test("the 80-code-point cut never separates a base letter from its marks", () => {
    const a79 = "a".repeat(79);
    expect(baseNameFor(`${a79}e\u0301\u0302x`)).toBe(a79); // e + two marks would straddle the cut: the cluster goes
    expect(baseNameFor(`${"a".repeat(78)}e\u0301x`)).toBe(`${"a".repeat(78)}e\u0301`); // fits exactly: kept whole
    expect(baseNameFor("a".repeat(100))).toBe("a".repeat(80)); // unchanged
  });
  test("a standalone combining mark (no letter or digit before it) is dropped", () => {
    expect(baseNameFor("\u0301Ash")).toBe("Ash");
    expect(baseNameFor("\u0301")).toBe("untitled");
    expect(baseNameFor("Zoe\u0308 \u0301 Lin")).toBe("Zoe\u0308-Lin");
    expect(baseNameFor("Zoë")).toBe("Zoë");
  });
});

describe("2. unresolved-judgement: a deleted real key ending #n is not read as a sibling's repeat", () => {
  const ID = "unresolved-judgement";
  const paths = (doc: JsonObject, pending: string[]) => found(doc, ID, "card", { pending }).map((d) => d.path);
  test("the deleted key turn#3 beside a key turn: the warning is on the object that held it, not on turn", () => {
    const doc = card({ variables: { turn: "x" } });
    expect(paths(doc, ["v:/data/variables/turn#3"])).toEqual(["/data/variables"]);
  });
  test("a repeat is read as one when another pending change of the same step names its base path", () => {
    const doc = card({ variables: { turn: "x" } });
    expect(paths(doc, ["v:/data/variables/turn", "v:/data/variables/turn#2"])).toEqual(["/data/variables/turn", "/data/variables/turn"]);
    expect(paths(doc, ["v:/data/variables/turn#2", "v:/data/variables/turn#3"])).toEqual(["/data/variables/turn", "/data/variables/turn"]);
    // another step at that path is no evidence
    expect(paths(doc, ["w:/data/variables/turn", "v:/data/variables/turn#2"])).toEqual(["/data/variables/turn", "/data/variables"]);
  });
  test("#0 and #1 are never a repeat suffix; a real key that is there is always its own path", () => {
    const doc = card({ variables: { "hp#1": "1", "turn#3": "x" } });
    expect(paths(doc, ["v:/data/variables/hp#1", "v:/data/variables/gone#1", "v:/data/variables/gone#0", "v:/data/variables/turn#3"]))
      .toEqual(["/data/variables/hp#1", "/data/variables/gone#1", "/data/variables/gone#0", "/data/variables/turn#3"]);
  });
});

describe("2b. unresolved-judgement scales", () => {
  test("5000 pending repeats are resolved in linear time", { retry: 2 }, () => {
    const doc = card({ variables: { turn: "x" } });
    const pending = ["v:/data/variables/turn", ...Array.from({ length: 5000 }, (_, i) => `v:/data/variables/turn#${i + 2}`)];
    const t = Date.now();
    const ds = found(doc, "unresolved-judgement", "card", { pending });
    expect(Date.now() - t).toBeLessThan(2000);
    expect(new Set(ds.map((d) => d.path))).toEqual(new Set(["/data/variables/turn"]));
    expect(ds).toHaveLength(5001);
  });
});

describe("3. kept-v4: * in an own-namespace root is only a list index", () => {
  test("an object keyed like an entry list is not the editor's namespace: the kept value goes back", () => {
    const doc: JsonObject = { data: { entries: { foo: { extensions: {} } }, extensions: { ccedit: { v4: {
      "/data/entries/foo/extensions/ccedit/x": 1,
      "/data/character_book/entries/0/extensions/ccedit/y": 2,
    } } } } };
    const rec = new Recorder();
    restoreKeptV4(doc, "card", rec);
    const data = doc.data as JsonObject;
    expect(((data.entries as JsonObject).foo as JsonObject).extensions).toEqual({ ccedit: { x: 1 } });
    // an entry's own namespace (a real index) still takes nothing: kept as a loss
    expect(rec.changes.map((c) => [c.kind, c.path])).toEqual([
      ["loss", "/data/character_book/entries/0/extensions/ccedit/y"],
      ["mechanical", "/data/entries/foo/extensions/ccedit/x"],
    ]);
  });
});

describe("4. card folders", () => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const read = (files: FolderFiles, path: string): JsonObject => JSON.parse(dec.decode(files.get(path))) as JsonObject;
  const set = (files: NameMap<Uint8Array>, path: string, v: Json): NameMap<Uint8Array> => files.set(path, enc.encode(JSON.stringify(v)));
  const problems = (files: FolderFiles): FolderProblem[] => {
    try {
      packFolder(files);
    } catch (e) {
      if (e instanceof FolderError) return e.problems;
      throw e;
    }
    return [];
  };
  const assets = new Map([["embeded://z/last.png", new Uint8Array([3])], ["embeded://a/first.png", new Uint8Array([1])], ["__asset:m.png", new Uint8Array([2])]]);
  const doc = () => card({
    description: "D",
    assets: [
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: "embeded://z/last.png", name: "z", ext: "png" },
      { type: "emotion", uri: "embeded://a/first.png", name: "a", ext: "png" },
    ],
  });
  const base = () => unpackCard(doc(), "card", { image: makePng(), assets }, { container: "charx", source: { fileName: "c.charx", sha256: "0".repeat(64) } });

  test("unknown keys in ccedit-folder.json or its source are bad-meta", () => {
    const meta = read(base(), FOLDER_META);
    expect(problems(set(base(), FOLDER_META, { ...meta, extra: 1 })).map((p) => [p.path, p.code])).toEqual([[FOLDER_META, "bad-meta"]]);
    expect(problems(set(base(), FOLDER_META, { ...meta, source: { ...(meta.source as JsonObject), x: 1 } })).map((p) => p.code)).toEqual(["bad-meta"]);
    expect(problems(set(base(), FOLDER_META, { ...meta, assets: "a" })).map((p) => p.code)).toEqual(["bad-meta"]);
    expect(problems(base())).toEqual([]);
  });
  test.each(["picture.png", "card.json", "book.json", FOLDER_META, "assets/a/first.png", "assets/__asset/m.png"])(
    "a text marker may not point at %s (bad-marker)", (target) => {
      const files = base();
      const c = read(files, "card.json");
      (c.data as JsonObject).personality = { $file: target };
      const found = problems(set(files, "card.json", c));
      expect(found).toContainEqual(expect.objectContaining({ path: "card.json", code: "bad-marker" }));
      expect(found.find((p) => p.code === "bad-marker")!.message).toContain(target);
    });
  test("pack gives the assets back in the order unpack wrote them, so CHARX bytes are stable", () => {
    const files = base();
    expect(read(files, FOLDER_META).assets).toEqual(["assets/z/last.png", "assets/a/first.png", "assets/__asset/m.png"]);
    const back = packFolder(files);
    expect([...back.binaries.assets.keys()]).toEqual([...assets.keys()]);
    const bytes = (d: JsonObject, image: Uint8Array | undefined, a: ReadonlyMap<string, Uint8Array>) =>
      writeCard(d, image ? { image, assets: a } : { assets: a }, "charx", { target: "v4+v31" }).bytes;
    expect(bytes(back.doc, back.binaries.image, back.binaries.assets)).toEqual(bytes(doc(), makePng(), assets));
  });
  test("a folder without the list (older ccedit) packs its assets in path order, as before", () => {
    const files = base();
    const { assets: _gone, ...meta } = read(files, FOLDER_META);
    const back = packFolder(set(files, FOLDER_META, meta));
    expect([...back.binaries.assets.keys()]).toEqual(["__asset:m.png", "embeded://a/first.png", "embeded://z/last.png"]);
  });
  test("an assets entry that is not under assets/ or repeats is a bad-meta problem; one naming no file is only left out", () => {
    const meta = read(base(), FOLDER_META);
    const listed = meta.assets as string[];
    const withList = (list: Json) => problems(set(base(), FOLDER_META, { ...meta, assets: list })).map((p) => [p.path, p.code]);
    expect(withList([...listed, "card.json"])).toEqual([[FOLDER_META, "bad-meta"]]);
    expect(withList([...listed, "assets/none.png"])).toEqual([]);
    expect(withList([listed[0]!, ...listed])).toEqual([[FOLDER_META, "bad-meta"]]);
    expect(withList(listed)).toEqual([]);
  });
  test("deleting an asset file from the folder packs, in the order of the rest", () => {
    const files = base();
    files.delete("assets/a/first.png");
    // the card still lists it: its own missing-file check reports that, not the order list
    expect(problems(files).map((p) => [p.path, p.code]).filter(([path]) => path === FOLDER_META)).toEqual([]);
    const c = read(files, "card.json");
    const data = c.data as JsonObject;
    data.assets = (data.assets as JsonObject[]).filter((a) => a.uri !== "embeded://a/first.png");
    set(files, "card.json", c);
    const back = packFolder(files);
    expect([...back.binaries.assets.keys()]).toEqual(["embeded://z/last.png", "__asset:m.png"]);
  });
  test("a card with no assets writes no list (its folder is as before)", () => {
    expect(Object.keys(read(unpackCard(card(), "card", { assets: new Map() }, { container: "json" }), FOLDER_META))).toEqual(["format", "kind", "container"]);
  });
  test("an on-disk path with a control character is bad-marker", () => {
    const found = problems(base().set("text/odd\u0007.md", enc.encode("x")));
    expect(found.map((p) => [p.path, p.code])).toEqual([["text/odd\u0007.md", "bad-marker"]]);
    expect(problems(base().set("assets/x\n.png", new Uint8Array([1]))).map((p) => p.code)).toEqual(["bad-marker"]);
  });
});

describe("5. remote-image-link: a > inside a quoted attribute does not end the tag", () => {
  const ID = "remote-image-link";
  test.each([
    `<img alt="a > b" src="https://h.example/x.png">`,
    `<img title='1>0' data-x="y" src=https://h.example/x.png>`,
    `<img alt="say \"hi\"" src="https://h.example/x.png">`,
  ])("%s", (html) => {
    expect(found(card({ first_mes: html }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
  });
  test.each([
    `<img alt=it's src="https://h.example/x.png">`,
    `<img alt="x" title=don't src=https://h.example/x.png>`,
    `<img alt = "a > b" src = 'https://h.example/x.png'>`,
  ])("a quote opens a value only right after =: %s", (html) => {
    expect(found(card({ first_mes: html }), ID).map((d) => d.path)).toEqual(["/data/first_mes"]);
  });
  test("an adversarial 200 KB input of apostrophes and equals signs costs its length", { timeout: 60_000 }, () => {
    // Linear: the large run (4 times the size) about 4 times the small one, where a quadratic cost is 16 (phase 19
    // final fix wave: the bare bound failed in full runs at a load of 5 to 12).
    for (const unit of [`<img a=' `, `<img a= "`, `<img ='=`]) {
      expectCostGrowth(unit, (n) => found(card({ description: scanned(unit.repeat(n)) }), ID), checkedRepeats(unit) / 4);
    }
  });
  test("adversarial 200 KB inputs with stray quotes and nested tags cost their length", { timeout: 60_000 }, () => {
    // Linear: the large run (4 times the size) about 4 times the small one, where a quadratic cost is 16 (phase 19
    // final fix wave: the bare bound failed in full runs at a load of 5 to 12).
    const units = [
      `<img a="${"<img ".repeat(199)}" `,
      `<img =${" ".repeat(300)}"${"<img ".repeat(100)}"`,
      `<img a='${`<img "`.repeat(30)}' `,
      "<img ",
      `<img src="//h.example/${"a".repeat(2000)}`,
    ];
    for (const unit of units) {
      expectCostGrowth(unit.slice(0, 20), (n) => found(card({ description: scanned(unit.repeat(n)) }), ID), checkedRepeats(unit) / 4);
    }
  });
  test("an <img> inside a quoted value is not a tag of its own; a later tag is still read", () => {
    expect(found(card({ first_mes: `<img alt="<img src=https://a.example/x.png>">` }), ID)).toEqual([]);
    expect(found(card({ first_mes: `<img alt="<img src=https://a.example/x.png>"> <img src=https://b.example/y.png>` }), ID)).toHaveLength(1);
    expect(found(card({ first_mes: `<img alt=" <img src=https://a.example/x.png>` }), ID)).toHaveLength(1);
  });
  test("src inside a quoted value is not the tag's src; a > outside quotes still ends it", () => {
    expect(found(card({ first_mes: `<img alt="src=https://h.example/x.png">` }), ID)).toEqual([]);
    expect(found(card({ first_mes: `<img alt=x> src="https://h.example/x.png"` }), ID)).toEqual([]);
  });
  test("adversarial quoted 200 KB inputs cost their length", { timeout: 60_000 }, () => {
    // Linear: the large run (4 times the size) about 4 times the small one, where a quadratic cost is 16 (phase 19
    // final fix wave: the bare bound failed in full runs at a load of 5 to 12).
    for (const unit of [`<img alt="${"a".repeat(990)}" `, "<img '", `<img a="b" `]) {
      expectCostGrowth(unit.slice(0, 20), (n) => found(card({ description: scanned(unit.repeat(n)) }), ID), checkedRepeats(unit) / 4);
    }
  });
});

describe("6. repeated-text: a total budget of 2,000,000 characters", () => {
  const ID = "repeated-text";
  const sentence = "The harbour master keeps a ledger of every ship.";
  test("past the budget the remaining places are not checked, and one info says so", () => {
    const filler = (n: number) => `${"x ".repeat(n / 2)}`;
    const doc = withEntries(
      ...Array.from({ length: 11 }, (_, i) => entry({ id: `e${i}`, content: `${filler(190_000)}\n${sentence}` })),
      entry({ id: "late", content: sentence }),
    );
    (doc.data as JsonObject).description = sentence;
    const ds = found(doc, ID);
    // the description and 10 entries of about 190,000 characters fit; entry 10 would pass 2,000,000, so it and "late" are skipped
    expect(ds.filter((d) => d.severity === "warning").map((d) => d.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `/data/character_book/entries/${i}/content`));
    expect(ds.filter((d) => d.severity === "info")).toEqual([{ rule: ID, severity: "info", path: "/data/character_book/entries/10/content",
      message: "The card's texts pass 2,000,000 characters in all, so 2 places from /data/character_book/entries/10 on were not checked for repeated sentences." }]);
  });
  test("exactly 2,000,000 characters are all checked; one more and the last place is skipped", () => {
    const full = Array.from({ length: 10 }, (_, i) => entry({ id: `f${i}`, content: "x".repeat(200_000) }));
    expect(found(withEntries(...full), ID)).toEqual([]);
    expect(found(withEntries(...full, entry({ id: "one", content: "y" })), ID)).toEqual([{ rule: ID, severity: "info", path: "/data/character_book/entries/10/content",
      message: "The card's texts pass 2,000,000 characters in all, so 1 place from /data/character_book/entries/10 on was not checked for repeated sentences." }]);
  });
  test("a standalone lorebook is not checked at all (its entries are never compared with each other), so it has no info", () => {
    const many = Array.from({ length: 11 }, (_, i) => entry({ id: `f${i}`, content: "x".repeat(200_000) }));
    expect(found(book(...many), ID, "lorebook")).toEqual([]);
  });
  test("under the budget there is no info", () => {
    const doc = withEntries(entry({ id: "a", content: sentence }));
    (doc.data as JsonObject).description = sentence;
    expect(found(doc, ID).map((d) => d.severity)).toEqual(["warning"]);
  });
});

describe("7. World Info edge cases (tests of today's behaviour)", () => {
  // Phase 11 Task 4: World Info is read as the reference's app reader reads it (references/app-readers.md, ST-WI).
  test("entries without uid have no id: the entry's key is not an id (ST-WI step 3); §13.4 step 2 gives each one", () => {
    const { doc, report } = liftJson({ entries: { 7: { key: ["a"], content: "x" }, "007": { key: ["b"], content: "y" } } }, { fileName: "w.json" });
    const entries = (doc.data as JsonObject).entries as JsonObject[];
    // JavaScript's key order: the index key 7 first, then "007".
    expect(entries.map((e) => [e.id, e.keys])).toEqual([[0, ["a"]], [1, ["b"]]]);
    expect(report.changes.filter((c) => c.step === "lorebook.ids").map((c) => [c.path, c.after])).toEqual([
      ["/data/entries/0/id", 0], ["/data/entries/1/id", 1],
    ]);
  });
  test("a V1-like object with a string name and an empty entries object is World Info; the name is left out but kept", () => {
    const json = { name: "Lore", entries: {} };
    expect(detect(json)).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
    const { doc, report } = liftJson(json);
    expect(doc).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { entries: [], extensions: { ccedit: { original: { "/name": "Lore" } } } } });
    expect(report.changes.filter((c) => c.kind === "loss").map((c) => c.specRef)).toEqual(["references/app-readers.md, ST-WI step 2"]);
  });
});
