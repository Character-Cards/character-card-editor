import { describe, expect, test } from "vitest";
import { liftJson } from "../src/index.ts";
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
    expect(judgements(card).length).toBeGreaterThan(0);
    expect(judgements(card, false)).toHaveLength(0);
  });
  test("{{User}} is tidied by default and left with extras: false", () => {
    const card = v3({ description: "Hi {{User}}" });
    expect((liftJson(card).doc.data as JsonObject).description).toBe("Hi {{user}}");
    expect((liftJson(card, { extras: false }).doc.data as JsonObject).description).toBe("Hi {{User}}");
  });
});
