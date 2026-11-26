import { describe, expect, test } from "vitest";
import { appendixD, liftJson } from "../src/index.ts";

const v31 = (extensions: Record<string, unknown>, data: Record<string, unknown> = {}) => ({
  spec: "chara_card_v3",
  spec_version: "3.1",
  data: { name: "N", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
    system_prompt: "", post_history_instructions: "", alternate_greetings: [], group_only_greetings: [], tags: [], creator: "",
    character_version: "", extensions, ...data },
});
const lift = (c: unknown) => liftJson(c, { extras: false });
const dataOf = (c: unknown) => (lift(c).doc as { data: Record<string, unknown> }).data;
type Kept = { ccedit?: { original?: Record<string, unknown> } };

describe("§13.3 talkativeness", () => {
  test("above 1 becomes 1 and below 0 becomes 0, with no spec loss", () => {
    for (const [from, to] of [[1.5, 1], [-0.5, 0]] as const) {
      const r = lift(v31({ talkativeness: from }));
      expect((r.doc as { data: { talkativeness: number } }).data.talkativeness).toBe(to);
      expect(r.report.specLosses).toEqual([]);
    }
  });
  test("the card's own field is clamped with extras; the base path drops it as V4 refuses it, and keeps it (CHOICES \"Step 3, schema\")", () => {
    const off = dataOf(v31({}, { talkativeness: 3 }));
    expect(off.talkativeness).toBeUndefined();
    expect((off.extensions as Kept).ccedit?.original?.["/data/talkativeness"]).toBe(3);
    const on = (liftJson(v31({}, { talkativeness: 3 })).doc as { data: Record<string, unknown> }).data;
    expect(on.talkativeness).toBe(1);
    expect((on.extensions as Kept).ccedit?.original?.["/data/talkativeness"]).toBe(3);
  });
  test("the original is kept", () => {
    const ext = dataOf(v31({ talkativeness: 1.5 })).extensions as Kept;
    expect(ext.ccedit?.original?.["/data/extensions/talkativeness"]).toBe(1.5);
  });
});

describe("§13.3 depth_prompt", () => {
  test("a fraction is rounded down and reported changed", () => {
    const r = lift(v31({ depth_prompt: { prompt: "p", depth: 2.7 } }));
    expect((r.doc as { data: { depth_prompt: { depth: number } } }).data.depth_prompt.depth).toBe(2);
    expect(r.report.specLosses).toEqual([{ pointer: "/data/extensions/depth_prompt/depth", kind: "changed", rule: "§13.3" }]);
  });
  test("a negative depth becomes 0 with no spec loss", () => {
    const r = lift(v31({ depth_prompt: { prompt: "p", depth: -2 } }));
    expect((r.doc as { data: { depth_prompt: { depth: number } } }).data.depth_prompt.depth).toBe(0);
    expect(r.report.specLosses).toEqual([]);
  });
  test("a null prompt becomes an empty string", () => {
    expect(dataOf(v31({ depth_prompt: { prompt: null, depth: 3 } })).depth_prompt).toEqual({ prompt: "", depth: 3 });
  });
  test("the original depth is kept", () => {
    const ext = dataOf(v31({ depth_prompt: { prompt: "p", depth: 2.7 } })).extensions as Kept;
    expect(ext.ccedit?.original?.["/data/extensions/depth_prompt/depth"]).toBe(2.7);
  });
  test("a prompt that isn't text: the base path drops the depth_prompt as V4 refuses it, as toV4 does (CHOICES \"Step 3, schema\")", () => {
    const off = dataOf(v31({ depth_prompt: { prompt: 7, depth: 3 } }));
    expect(off.depth_prompt).toBeUndefined();
    expect((off.extensions as Kept).ccedit?.original?.["/data/extensions/depth_prompt"]).toEqual({ prompt: 7, depth: 3 });
  });
  test("with extras, a prompt that isn't text is kept, replaced by \"\" and recorded as a loss", () => {
    const r = liftJson(v31({ depth_prompt: { prompt: 7, depth: 3 } }));
    const data = (r.doc as { data: Record<string, unknown> }).data;
    expect(data.depth_prompt).toEqual({ prompt: "", depth: 3 });
    expect((data.extensions as Kept).ccedit?.original?.["/data/extensions/depth_prompt/prompt"]).toBe(7);
    expect(r.report.changes.filter((c) => c.path === "/data/depth_prompt/prompt")).toEqual([expect.objectContaining({
      step: "v31-keys", kind: "loss", before: 7, after: "" })]);
  });
  test("a null prompt becomes \"\" with no loss recorded (nothing was lost)", () => {
    const r = lift(v31({ depth_prompt: { prompt: null, depth: 3 } }));
    expect(r.report.changes.filter((c) => c.path === "/data/depth_prompt/prompt")).toEqual([]);
  });
  test("a depth that isn't a number is dropped, kept, recorded as a loss and reported dropped", () => {
    const r = lift(v31({ depth_prompt: { prompt: "p", depth: "3" } }));
    const data = (r.doc as { data: Record<string, unknown> }).data;
    expect(data.depth_prompt).toEqual({ prompt: "p" });
    expect((data.extensions as Kept).ccedit?.original?.["/data/extensions/depth_prompt/depth"]).toBe("3");
    expect(r.report.changes.filter((c) => c.path === "/data/depth_prompt/depth")).toEqual([expect.objectContaining({
      step: "v31-keys", kind: "loss", before: "3", after: undefined })]);
    expect(r.report.specLosses).toEqual([{ pointer: "/data/extensions/depth_prompt/depth", kind: "dropped", rule: "§13.3" }]);
  });
});

describe("Appendix D use_regex", () => {
  const v2 = (entries: unknown[]) => ({
    spec: "chara_card_v2", spec_version: "2.0",
    data: { name: "N", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
      system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "",
      extensions: {}, character_book: { extensions: {}, entries } },
  });
  test("a present use_regex is kept, a missing one is false", () => {
    const { doc } = appendixD(v2([
      { keys: ["a"], content: "x", extensions: {}, enabled: true, insertion_order: 0, use_regex: true },
      { keys: ["b"], content: "y", extensions: {}, enabled: true, insertion_order: 1 },
    ]));
    const entries = (doc as { data: { character_book: { entries: { use_regex: boolean }[] } } }).data.character_book.entries;
    expect(entries.map((e) => e.use_regex)).toEqual([true, false]);
  });
});
