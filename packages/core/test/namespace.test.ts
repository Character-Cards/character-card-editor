import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { writeV4 } from "../src/write/write.ts";
import { clone, type JsonObject } from "../src/json.ts";

const ext = (o: JsonObject) => o.extensions as JsonObject;
const v4 = (data: JsonObject) => ({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "C", ...data } });
const steps = (r: ReturnType<typeof liftJson>) => r.report.changes.filter((c) => c.step === "ccedit-namespace").map((c) => [c.kind, c.path]);

describe("a source that already carries extensions.ccedit", () => {
  test("an earlier run's source is dropped (info); original is kept and merged", () => {
    const input = v4({ extensions: { ccedit: { source: { fileName: "old.json" }, original: { "/data/x": 1 }, other: "kept" } } });
    const before = clone(input);
    const lifted = liftJson(input);
    expect(input).toEqual(before);
    expect(steps(lifted)).toEqual([["info", "/data/extensions/ccedit/source"]]);
    expect(ext(lifted.doc.data as JsonObject).ccedit).toEqual({ original: { "/data/x": 1 }, other: "kept" });
    const v3 = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", talkativeness: "lots", extensions: { ccedit: { original: { "/data/x": 1 } } } } });
    expect(ext(v3.doc.data as JsonObject).ccedit).toEqual({ original: { "/data/x": 1, "/data/talkativeness": "lots" } });
  });
  test("the writer adds the new source, unless there is no provenance", () => {
    const { doc } = liftJson(v4({ extensions: { ccedit: { source: { fileName: "old.json" } } } }));
    expect(ext(doc.data as JsonObject).ccedit).toBeUndefined();
    const provenance = { sha256: "ab", fileName: "new.json", form: "v4" as const, converter: "0.1.0" };
    const written = writeV4(doc, { assets: new Map() }, "json", { provenance });
    expect(ext(written.doc.data as JsonObject).ccedit).toEqual({ source: provenance });
    expect(ext(writeV4(doc, { assets: new Map() }, "json").doc.data as JsonObject).ccedit).toBeUndefined();
  });
  test("a non-object ccedit is kept as a loss, not replaced silently", () => {
    const lifted = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", extensions: { ccedit: "mine", talkativeness: "lots" } } });
    expect(steps(lifted)).toEqual([["loss", "/data/extensions/ccedit"]]);
    expect(ext(lifted.doc.data as JsonObject).ccedit).toEqual({ original: { "/data/extensions/ccedit": "mine", "/data/extensions/talkativeness": "lots" } });
    // The change records what was put there, before the lift merged further kept values in.
    const change = lifted.report.changes.find((c) => c.step === "ccedit-namespace")!;
    expect([change.before, change.after]).toEqual(["mine", { original: { "/data/extensions/ccedit": "mine" } }]);
  });
  test("a non-object original is kept as a loss", () => {
    const lifted = liftJson(v4({ extensions: { ccedit: { original: [1, 2] } } }));
    expect(steps(lifted)).toEqual([["loss", "/data/extensions/ccedit/original"]]);
    expect(ext(lifted.doc.data as JsonObject).ccedit).toEqual({ original: { "/data/extensions/ccedit/original": [1, 2] } });
    const change = lifted.report.changes.find((c) => c.step === "ccedit-namespace")!;
    expect([change.before, change.after]).toEqual([[1, 2], { "/data/extensions/ccedit/original": [1, 2] }]);
  });
  test("lorebooks and entries: kept relative to their own book or entry; an entry's source is not provenance", () => {
    const lifted = liftJson({
      spec: "lorebook_v3",
      data: {
        extensions: { ccedit: 7 },
        entries: ["junk", { id: "a", keys: ["k"], content: "A", extensions: { ccedit: { original: "x", source: "s" } } }],
      },
    });
    expect(steps(lifted)).toEqual([["loss", "/data/extensions/ccedit"], ["loss", "/data/entries/0/extensions/ccedit/original"]]);
    const data = lifted.doc.data as JsonObject;
    expect(ext(data).ccedit).toEqual({ original: { "/extensions/ccedit": 7, "/entries/0": "junk" } });
    expect(ext((data.entries as JsonObject[])[0]!).ccedit).toEqual({ original: { "/extensions/ccedit/original": "x" }, source: "s" });
  });
  test("a card's character_book entries are tidied too", () => {
    const lifted = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", character_book: { entries: [{ id: 1, keys: [], content: "", extensions: { ccedit: null } }] } } });
    expect(steps(lifted)).toEqual([["loss", "/data/character_book/entries/0/extensions/ccedit"]]);
  });
  test("a card without the namespace has no such change", () => {
    expect(steps(liftJson(v4({})))).toEqual([]);
  });
});
