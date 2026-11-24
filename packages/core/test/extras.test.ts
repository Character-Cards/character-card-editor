import { describe, expect, test } from "vitest";
import { appendixD, liftJson } from "../src/index.ts";
import type { JsonObject } from "../src/index.ts";

const v3 = (data: JsonObject = {}): JsonObject => ({
  spec: "chara_card_v3", spec_version: "3.0",
  data: { name: "A", description: "", personality: "", scenario: "", first_mes: "", mes_example: "", creator_notes: "",
    system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "", character_version: "",
    extensions: {}, group_only_greetings: [], ...data },
});
const judgements = (j: JsonObject, extras?: boolean) =>
  liftJson(j, extras === undefined ? {} : { extras }).report.changes.filter((c) => c.kind === "judgement");

describe("extras option", () => {
  test("a pov tag without user_pov is read by default, not with extras: false", () => {
    const card = v3({ tags: ["male pov"] });
    expect(judgements(card).map((c) => c.step)).toContain("tags-pov");
    expect(judgements(card, false).map((c) => c.step)).not.toContain("tags-pov");
    expect((liftJson(card, { extras: false }).doc.data as JsonObject).user_pov).toBeUndefined();
  });
  test("a SillyTavern entry's delay gives its Appendix F judgement by default, not with extras: false", () => {
    const card = v3({ character_book: { extensions: {}, entries: [
      { keys: ["k"], content: "c", extensions: { delay: 3 }, enabled: true, insertion_order: 0, id: 0 }] } });
    expect(judgements(card).map((c) => c.step)).toEqual(["appendix-f.sillytavern-entry"]);
    expect(judgements(card, false)).toHaveLength(0);
  });
  test("{{User}} is tidied by default and left with extras: false", () => {
    const card = v3({ description: "Hi {{User}}" });
    expect((liftJson(card).doc.data as JsonObject).description).toBe("Hi {{user}}");
    expect((liftJson(card, { extras: false }).doc.data as JsonObject).description).toBe("Hi {{User}}");
  });
  test("with extras: false a card that already has user_pov is still compared with its tags", () => {
    const card = v3({ tags: ["Male POV"], extensions: { user_pov: { genders: ["female"], role: "a passenger" } } });
    const lifted = liftJson(card, { extras: false });
    expect((lifted.doc.data as JsonObject).user_pov).toEqual({ genders: ["male"], role: "a passenger" });
    expect(lifted.report.changes.map((c) => c.step)).toContain("tags-pov");
  });
});

describe("appendixD on a V2 card whose group_only_greetings is not a list", () => {
  test("the value is kept under extensions.ccedit.original and the loss recorded", () => {
    const card = v3({ group_only_greetings: "hello" });
    card.spec = "chara_card_v2";
    card.spec_version = "2.0";
    const { doc, report } = appendixD(card);
    const data = doc.data as JsonObject;
    expect(data.group_only_greetings).toEqual([]);
    expect(((data.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/data/group_only_greetings": "hello" });
    expect(report.specLosses).toEqual([{ pointer: "/data/group_only_greetings", kind: "dropped", rule: "Appendix D" }]);
    expect(report.changes.filter((c) => c.step === "v2-to-v3" && c.kind === "loss")).toHaveLength(1);
  });
  test("a lifted V2 card's report has exactly one v2-to-v3 change", () => {
    const card = v3();
    card.spec = "chara_card_v2";
    card.spec_version = "2.0";
    expect(liftJson(card).report.changes.filter((c) => c.step === "v2-to-v3")).toHaveLength(1);
  });
});
