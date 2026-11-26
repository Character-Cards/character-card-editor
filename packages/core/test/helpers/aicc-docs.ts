import type { JsonObject } from "../../src/json.ts";

/** An AICC 1.0 document shaped like the real files (spec §2), every field present. Override any part. */
export function aiccDoc(data: JsonObject = {}, top: JsonObject = {}): JsonObject {
  return {
    spec: "aicc_card", spec_version: "1.0", id: "c0ffee00-0000-4000-8000-000000000001",
    data: {
      name: "Wren Calder", general_description: "{{char}} keeps the lighthouse at Gull Point.",
      appearance: "", background_history: "", world_setting_context: "{{user}} arrives by the last ferry.",
      personality: { core: "Dry, patient, curious.", behavior_rules: [], speech_style: { tone: "", verbosity: "", format: "", patterns: [] } },
      dialogue: { greetings: ["*The lamp turns.* You're late."], dialogue_examples: [], group_only_greetings: [] },
      prompts: { system_prompt: "", post_history_instructions: "", depth_prompt: { text: "", depth: 4, role: "system" } },
      world: { worldbook_name: "", worldbook_entries: [] },
      metadata: { card_format: "AICC-Chat", char_ui_name: "", creator: "tester", notes: "Made for tests.", version: "1.0", tags: ["Original"] },
      ...data,
    },
    aicc_id: "c0ffee00-0000-4000-8000-000000000002", aicc_version: { id: 7, number: 1 },
    ...top,
  };
}

/** A V2 lorebook entry as AICC writes them. */
export const aiccEntry = (id: number, keys: string[], content: string, position = "before_char"): JsonObject => ({
  id, keys, secondary_keys: [], content, comment: "", enabled: true, constant: false, selective: false,
  insertion_order: 100, position, use_regex: false, extensions: {},
});

/** A V3 card as an original, and the AICC document AICC makes from it (spec §2's own differences only). */
export function withOriginal(): { original: JsonObject; aicc: JsonObject } {
  const original: JsonObject = { spec: "chara_card_v3", spec_version: "3.0", data: {
    name: "Wren Calder", description: "{{char}} keeps the lighthouse at Gull Point.", personality: "Dry, patient, curious.",
    scenario: "{{user}} arrives by the last ferry.", first_mes: "*The lamp turns.* You're late.", alternate_greetings: [],
    mes_example: "<START>\n{{char}}: a\n<START>\n{{char}}: b", creator_notes: "Made for tests.\nThis card was uploaded to https://aicharactercards.com, please come back and rate the card if you enjoy it to help other users find the card.",
    system_prompt: "", post_history_instructions: "", tags: ["Original"], creator: "tester", character_version: "1.0",
    group_only_greetings: [], extensions: { depth_prompt: { prompt: "", depth: 4, role: "system" } },
    character_book: { name: "Gull Point", entries: [{ id: 1, name: "Lamp", keys: ["lamp"], secondary_keys: [], content: "The lamp is old.",
      comment: "", enabled: true, constant: false, selective: false, insertion_order: 100, position: "after_char", priority: 100, extensions: {} }] } } };
  const aicc = aiccDoc({
    dialogue: { greetings: ["*The lamp turns.* You're late."], dialogue_examples: ["{{char}}: a", "{{char}}: b"], group_only_greetings: [] },
    world: { worldbook_name: "Gull Point", worldbook_entries: [{ ...aiccEntry(0, ["lamp"], "The lamp is old."), comment: "Lamp" }] },
    metadata: { card_format: "AICC-Chat", char_ui_name: "", creator: "tester", notes: "Made for tests.\n\nThis character was uploaded to aicharactercards.com", version: "1.0", tags: ["Original"] },
  }, { imported_from: { format: "chara_card_v3", source: "json", original } });
  return { original, aicc };
}
