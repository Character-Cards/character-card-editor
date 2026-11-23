import type { JsonObject } from "./json.ts";

/** V4 §5.1: creation_date and modification_date are unix time in whole seconds, UTC. */
const seconds = (now: Date): number => Math.floor(now.getTime() / 1000);

/** The smallest V4 card that passes schema validation (phase 4 §2.2): every field the schema requires, strings
 * empty and lists empty, `creation_date` and `modification_date` set to `now` in unix seconds (V4 §5.1). V4 requires
 * an id only on lorebook entries, and a blank card has none, so `newId` is never called; it is part of the signature
 * for documents that will carry entries. */
export function blankCard(now: Date = new Date(), _newId?: () => string): JsonObject {
  const date = seconds(now);
  return {
    spec: "chara_card_v4",
    spec_version: "4.0",
    data: {
      name: "", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "",
      mes_example: "", system_prompt: "", post_history_instructions: "", first_mes: "", alternate_greetings: [],
      group_only_greetings: [], creator_notes: "", creation_date: date, modification_date: date, extensions: {},
    },
  };
}

/** The smallest V4 lorebook that passes schema validation (V4 §8): no entries, so no ids (`newId` is never called),
 * and no dates (a lorebook has none). `now` is accepted for symmetry with blankCard. */
export function blankLorebook(_now: Date = new Date(), _newId?: () => string): JsonObject {
  return { spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } };
}
