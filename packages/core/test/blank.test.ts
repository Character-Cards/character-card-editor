import { describe, expect, test } from "vitest";
import { blankCard, blankLorebook, validate, type JsonObject } from "../src/index.ts";

const NOW = new Date("2026-11-23T12:34:56.789Z");
const SECONDS = 1795437296; // NOW in whole unix seconds (V4 §5.1: creation_date is unix time in seconds, UTC)

describe("blankCard", () => {
  test("validates with no diagnostics but the note that there is no greeting yet", () => {
    expect(validate(blankCard(), "card").map((d) => d.rule)).toEqual(["greeting-empty"]);
  });
  test("is the smallest V4 card: every required field, strings empty, both dates set to now in seconds", () => {
    expect(blankCard(NOW)).toEqual({
      spec: "chara_card_v4", spec_version: "4.0",
      data: {
        name: "", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "",
        mes_example: "", system_prompt: "", post_history_instructions: "", first_mes: "", alternate_greetings: [],
        group_only_greetings: [], creator_notes: "", creation_date: SECONDS, modification_date: SECONDS, extensions: {},
      },
    });
  });
  test("each call gives a new object", () => {
    const a = blankCard(NOW);
    ((a.data as JsonObject).tags as string[]).push("x");
    expect((blankCard(NOW).data as JsonObject).tags).toEqual([]);
  });
  test("V4 requires no id on a blank card (no entries), so newId is never called", () => {
    let calls = 0;
    blankCard(NOW, () => `id${++calls}`);
    expect(calls).toBe(0);
  });
});

describe("blankLorebook", () => {
  test("validates with no diagnostics at all", () => {
    expect(validate(blankLorebook(), "lorebook")).toEqual([]);
  });
  test("is the smallest V4 lorebook: no entries, no dates (a lorebook has none)", () => {
    let calls = 0;
    expect(blankLorebook(NOW, () => `id${++calls}`)).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } });
    expect(calls).toBe(0);
  });
});
