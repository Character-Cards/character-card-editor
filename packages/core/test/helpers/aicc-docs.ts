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
