import { describe, expect, test } from "vitest";
import { applyDecisions, decisionKey } from "../src/decisions.ts";
import { liftJson, type LiftResult } from "../src/lift/lift.ts";
import { entriesForCompare, examplesForCompare, notesForCompare } from "../src/lift/aicc-compare.ts";
import { withOriginal } from "./helpers/aicc-docs.ts";

const BUILT = "Read as an AICC card; built from the V2/V3 card it embeds";
const BOOK = "AICC's copy of the lorebook differs from the original it embeds; it is kept in extensions.aicc.data.world.";
const FALLBACK = "The original card AICC embeds couldn't be read; built from AICC's copy instead.";

const differs = (r: LiftResult) => r.report.changes.filter((c) => c.step === "aicc.differs");
const ext = (r: LiftResult) => (r.doc.data as any).extensions.aicc;
const reject = (r: LiftResult, path: string) => {
  const j = differs(r).find((c) => c.path === path)!;
  return applyDecisions(r.doc, r.report, { [decisionKey(j)]: { kind: "reject" } }).doc.data as any;
};

describe("AICC with an embedded original (phase 13 §4)", () => {
  test("a faithful copy lifts as the original, plus extensions.aicc", () => {
    const { original: orig, aicc } = withOriginal();
    const r = liftJson(aicc);
    const plain = liftJson(orig);
    expect(r.report.form).toBe("aicc-card");
    expect(r.report.changes[0]).toMatchObject({ step: "aicc", kind: "mechanical", message: BUILT });
    expect(differs(r)).toEqual([]);
    expect(r.report.changes.filter((c) => c.message === BOOK)).toEqual([]);
    const doc = structuredClone(r.doc);
    delete (doc.data as any).extensions.aicc;
    expect(doc).toEqual(plain.doc);
    expect((r.doc.data as any).character_book.entries[0].position).toBe((plain.doc.data as any).character_book.entries[0].position);
    expect(JSON.stringify((r.doc.data as any).character_book.entries[0])).not.toContain("before_char");
  });

  test("an edited description and an extra greeting are two judgements", () => {
    const { aicc } = withOriginal();
    const d = aicc.data as any;
    d.general_description = "{{char}} keeps the lamp.";
    d.dialogue.greetings = ["*The lamp turns.* You're late.", "Another night."];
    const r = liftJson(aicc);
    const js = differs(r);
    expect(js.map((c) => c.path)).toEqual(["/data/description", "/data/first_mes"]);
    expect(js[0]).toMatchObject({ kind: "judgement", specRef: "phase 13 §4", before: "{{char}} keeps the lighthouse at Gull Point.",
      after: "{{char}} keeps the lighthouse at Gull Point.", message: "AICC's copy of description differs from the original it embeds.",
      alternatives: [{ label: "Use AICC's copy" }] });
    expect((r.doc.data as any).description).toBe("{{char}} keeps the lighthouse at Gull Point.");
    expect(reject(r, "/data/description").description).toBe("{{char}} keeps the lamp.");
    const out = reject(r, "/data/first_mes");
    expect(out.first_mes).toBe("*The lamp turns.* You're late.");
    expect(out.alternate_greetings).toEqual(["Another night."]);
  });

  test("a background history makes the description's alternative the fold", () => {
    const { aicc } = withOriginal();
    (aicc.data as any).background_history = "Raised on the ferry.";
    const r = liftJson(aicc);
    expect(differs(r).map((c) => c.path)).toEqual(["/data/description"]);
    expect(reject(r, "/data/description").description).toBe("{{char}} keeps the lighthouse at Gull Point.\n\nRaised on the ferry.");
  });

  test("a differing lorebook is one info change, no judgement", () => {
    const { aicc } = withOriginal();
    (aicc.data as any).world.worldbook_entries[0].keys = ["lantern"];
    const r = liftJson(aicc);
    expect(differs(r)).toEqual([]);
    const book = r.report.changes.filter((c) => c.message === BOOK);
    expect(book).toHaveLength(1);
    expect(book[0]).toMatchObject({ step: "aicc", kind: "info", specRef: "phase 13 §4" });
    expect(ext(r).data.world.worldbook_entries[0].keys).toEqual(["lantern"]);
  });

  test("extensions.aicc holds the AICC document without the original", () => {
    const { aicc } = withOriginal();
    const e = ext(liftJson(aicc));
    expect(e.imported_from).toEqual({ format: "chara_card_v3", source: "json" });
    expect(e).toMatchObject({ id: "c0ffee00-0000-4000-8000-000000000001", aicc_id: "c0ffee00-0000-4000-8000-000000000002",
      aicc_version: { id: 7, number: 1 }, data: { metadata: { card_format: "AICC-Chat" } } });
  });

  test("a V2 original keeps its form", () => {
    const { original: orig, aicc } = withOriginal();
    orig.spec = "chara_card_v2";
    orig.spec_version = "2.0";
    const r = liftJson(aicc);
    expect(r.report.changes[0]!.message).toBe(BUILT);
    const doc = structuredClone(r.doc);
    delete (doc.data as any).extensions.aicc;
    expect(doc).toEqual(liftJson(orig).doc);
  });

  describe.each([
    ["a string", () => "not a card"],
    ["a V1 card", () => ({ name: "Wren", description: "d", personality: "", scenario: "", first_mes: "hi", mes_example: "" })],
    ["a document detect() refuses", () => ({ spec: "something_else", data: {} })],
  ])("an original that is %s falls back", (_, make) => {
    test("to AICC's copy, with the original kept", () => {
      const { aicc } = withOriginal();
      (aicc as any).imported_from.original = make();
      const r = liftJson(aicc);
      expect(r.report.changes[0]!.message).toBe("Read as an AICC card");
      expect(r.report.changes.filter((c) => c.message === FALLBACK)).toMatchObject([{ step: "aicc", kind: "info" }]);
      expect(differs(r)).toEqual([]);
      expect(ext(r).imported_from.original).toEqual(make());
      expect((r.doc.data as any).mes_example).toBe("<START>\n{{char}}: a\n<START>\n{{char}}: b");
    });
  });
});

describe("AICC comparison normalisations", () => {
  test("notes without the upload line", () => {
    expect(notesForCompare("A\n\n\n\nB\nUploaded to https://aicharactercards.com, rate it.\n")).toBe("A\n\nB");
  });
  test("examples split at <START>, any case", () => {
    expect(examplesForCompare("<start>\n a \n<START>\n\n<Start>b")).toEqual(["a", "b"]);
  });
  test("entries by keys, secondary keys and content", () => {
    expect(entriesForCompare([{ keys: ["k"], content: "c", id: 3 }, "x"])).toEqual([
      { keys: ["k"], secondary: [], content: "c" }, { keys: [], secondary: [], content: "" }]);
  });
});
