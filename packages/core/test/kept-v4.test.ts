import { expect, test } from "vitest";
import { liftJson, type JsonObject } from "../src/index.ts";

const v3 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "A", ...data } });
const dataOf = (doc: JsonObject) => doc.data as JsonObject;

test("a V3 card's extensions.ccedit.v4 goes back to its V4 pointers, and the map is removed", () => {
  const { doc, report } = liftJson(v3({
    assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }],
    extensions: { ccedit: { v4: { "/data/appearance": "tall", "/data/assets/0/alt": "a face", "/data/variables/hp": "10", "/data/extensions/rating": "theirs" } } },
  }));
  const data = dataOf(doc);
  expect(data.appearance).toBe("tall");
  expect((data.assets as JsonObject[])[0]!.alt).toBe("a face");
  expect(data.variables).toEqual({ hp: "10" });
  expect(data.extensions).toEqual({ rating: "theirs" });
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => [c.kind, c.path])).toEqual([
    ["mechanical", "/data/appearance"], ["mechanical", "/data/assets/0/alt"], ["mechanical", "/data/extensions/rating"], ["mechanical", "/data/variables/hp"],
  ]);
});

test("kept scripts go back at their indexes, between the ones Appendix F read", () => {
  const s = (n: number) => ({ find: `/s${n}/`, replace: "x", targets: ["translation"], mode: "display" });
  const { doc } = liftJson(v3({ extensions: {
    regex_scripts: [{ scriptName: "one", findRegex: "/s1/", replaceString: "x", placement: [2] }],
    ccedit: { v4: { "/data/scripts/2": s(2), "/data/scripts/0": s(0) } },
  } }));
  expect((dataOf(doc).scripts as JsonObject[]).map((x) => x.find)).toEqual(["/s0/", "/s1/", "/s2/"]);
});

test("a value whose place is gone or taken is kept in extensions.ccedit.original as a loss", () => {
  const { doc, report } = liftJson(v3({ description: "edited", extensions: { ccedit: { v4: { "/data/assets/3/alt": "x", "/data/description": "old" } } } }));
  expect(dataOf(doc).description).toBe("edited");
  expect((dataOf(doc).extensions as JsonObject).ccedit).toEqual({ original: {
    "/data/extensions/ccedit/v4/~1data~1assets~13~1alt": "x", "/data/extensions/ccedit/v4/~1data~1description": "old",
  } });
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["loss", "loss"]);
});

test("a V4 card's extensions.ccedit.v4 is left alone", () => {
  const { doc } = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "A", extensions: { ccedit: { v4: { "/data/appearance": "x" } } } } });
  expect(dataOf(doc).appearance).toBeUndefined();
});

test("an input's own extensions.ccedit.v4, kept by the export under its pointer, comes back", () => {
  const own = { "/data/appearance": "x" };
  const { doc } = liftJson(v3({ extensions: { ccedit: { v4: { "/data/appearance": "tall", "/data/extensions/ccedit/v4": own } } } }));
  expect(dataOf(doc).appearance).toBe("tall");
  expect((dataOf(doc).extensions as JsonObject).ccedit).toEqual({ v4: own });
});

test("kept pointers into the editor's own namespace are refused, except an input's own ccedit.v4", () => {
  const { doc, report } = liftJson(v3({ extensions: { ccedit: { v4: {
    "/data/extensions/ccedit/source": { sha256: "forged" }, "/data/extensions/ccedit/original": "str", "/data/scripts/9": { find: "/a/" },
  } } } }));
  const ccedit = (dataOf(doc).extensions as JsonObject).ccedit as JsonObject;
  expect(ccedit.source).toBeUndefined();
  expect(Object.keys(ccedit.original as JsonObject).sort()).toEqual([
    "/data/extensions/ccedit/v4/~1data~1extensions~1ccedit~1original", "/data/extensions/ccedit/v4/~1data~1extensions~1ccedit~1source",
    "/data/extensions/ccedit/v4/~1data~1scripts~19",
  ]);
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["loss", "loss", "loss"]);
});

test("a refused value leaves no container behind", () => {
  const { doc } = liftJson(v3({ extensions: { ccedit: { v4: { "/data/scripts/5": { find: "/a/" }, "/data/variables/__proto__": "x" } } } }));
  expect(dataOf(doc).scripts).toBeUndefined();
  expect(dataOf(doc).variables).toBeUndefined();
});

test("a kept pointer into an array the V3 card carries is taken, not inserted", () => {
  const { doc, report } = liftJson(v3({ alternate_greetings: ["mine"], extensions: { ccedit: { v4: { "/data/alternate_greetings/0": "injected" } } } }));
  expect(dataOf(doc).alternate_greetings).toEqual(["mine"]);
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["loss"]);
});

test("kept pointers into the book's or an entry's own namespace are refused too", () => {
  const { doc, report } = liftJson(v3({
    character_book: { entries: [{ keys: ["k"], content: "c", extensions: {} }], extensions: {} },
    extensions: { ccedit: { v4: {
      "/data/character_book/extensions/ccedit/original": "str", "/data/character_book/entries/0/extensions/ccedit": "str2",
    } } },
  }));
  const book = dataOf(doc).character_book as JsonObject;
  const entry = (book.entries as JsonObject[])[0]!;
  expect((book.extensions as JsonObject | undefined)?.ccedit).toBeUndefined();
  expect((entry.extensions as JsonObject | undefined)?.ccedit).toBeUndefined();
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["loss", "loss"]);
});

test("an extensions/ccedit pair inside a third-party extension is not the editor's namespace: it comes back", () => {
  const { doc, report } = liftJson(v3({
    character_book: { entries: [{ keys: ["k"], content: "c", extensions: { theirs: { extensions: {} } } }], extensions: { theirs: { extensions: {} } } },
    extensions: {
      myapp: { extensions: {} },
      ccedit: { v4: {
        "/data/extensions/myapp/extensions/ccedit": { kept: 1 },
        "/data/character_book/extensions/theirs/extensions/ccedit": "book",
        "/data/character_book/entries/0/extensions/theirs/extensions/ccedit": "entry",
      } },
    },
  }));
  const data = dataOf(doc);
  const book = data.character_book as JsonObject;
  const entry = (book.entries as JsonObject[])[0]!;
  expect(((data.extensions as JsonObject).myapp as JsonObject).extensions).toEqual({ ccedit: { kept: 1 } });
  expect(((book.extensions as JsonObject).theirs as JsonObject).extensions).toEqual({ ccedit: "book" });
  expect(((entry.extensions as JsonObject).theirs as JsonObject).extensions).toEqual({ ccedit: "entry" });
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["mechanical", "mechanical", "mechanical"]);
  expect((data.extensions as JsonObject).ccedit).toBeUndefined();
});

test("a standalone lorebook's own and its entries' namespaces are refused; a third-party pair is not", () => {
  const { doc, report } = liftJson({ spec: "lorebook_v3", data: {
    entries: [{ keys: ["k"], content: "c", extensions: { theirs: {} } }],
    extensions: { ccedit: { v4: {
      "/data/entries/0/extensions/ccedit/original": "no", "/data/extensions/ccedit/source": "no",
      "/data/entries/0/extensions/theirs/ccedit": "fine",
    } } },
  } });
  const entry = ((dataOf(doc).entries as JsonObject[])[0]!);
  expect((entry.extensions as JsonObject).theirs).toEqual({ ccedit: "fine" });
  expect(((entry.extensions as JsonObject).ccedit as JsonObject | undefined)?.original).toBeUndefined();
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => [c.path, c.kind])).toEqual([
    ["/data/entries/0/extensions/ccedit/original", "loss"], ["/data/entries/0/extensions/theirs/ccedit", "mechanical"], ["/data/extensions/ccedit/source", "loss"],
  ]);
});
