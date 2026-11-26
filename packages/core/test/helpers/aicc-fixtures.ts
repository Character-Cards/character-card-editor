// The AICC PNG fixtures (phase 13 §7), built from the document shapes in ./aicc-docs.ts. Run
// `node packages/core/test/helpers/aicc-fixtures.ts` to rewrite fixtures/apps/aicc/; the tests check the committed
// files are exactly these bytes. Like the real files, each PNG holds the same card in `ccv3` and `chara`, plus the
// `aicc_id` and `aicc-site-id` text chunks. Nothing here depends on the date or on chance.
import { mkdirSync, writeFileSync } from "node:fs";
import type { JsonObject } from "../../src/json.ts";
import { textChunk } from "../../src/container/png.ts";
import { aiccDoc, aiccEntry, withOriginal } from "./aicc-docs.ts";
import { cardChunk, makePng } from "./png.ts";

export const SITE_ID = "AICC-0000-0000-V1-0000000000";

/** Every spec §3 field non-empty, and no embedded original. */
export function noOriginal(): JsonObject {
  return aiccDoc({
    appearance: "Weathered, with a heavy wool coat.", background_history: "Raised on the ferry between the points.",
    personality: { core: "Dry, patient, curious.", behavior_rules: ["Never leaves the lamp unlit.", "Answers questions with questions."],
      speech_style: { tone: "Wry", verbosity: "Terse", format: "Plain sentences", patterns: ["Ends warnings with 'mind the rocks'."] } },
    dialogue: { greetings: ["*The lamp turns.* You're late.", "Back again, {{user}}?"], dialogue_examples: ["{{user}}: Is it safe?\n{{char}}: Depends on the tide."], group_only_greetings: ["Everyone up the stairs."] },
    prompts: { system_prompt: "You are {{char}}.", post_history_instructions: "Stay in character.", depth_prompt: { text: "The lamp must never go out.", depth: 3, role: "system" } },
    world: { worldbook_name: "Gull Point", worldbook_entries: [aiccEntry(0, ["lamp"], "The lamp is old."), aiccEntry(1, ["ferry", "boat"], "The last ferry leaves at dusk.", "after_char")] },
    metadata: { card_format: "AICC-Chat", char_ui_name: "Wren", creator: "tester", notes: "Made for tests.", version: "1.0", tags: ["Original", "Coast"] },
  });
}

export function originalEdited(): JsonObject {
  const { aicc } = withOriginal();
  const d = aicc.data as JsonObject;
  const dialogue = d.dialogue as JsonObject;
  d.general_description = "{{char}} keeps the lamp.";
  dialogue.greetings = ["*The lamp turns.* You're late.", "Another night."];
  return aicc;
}

export function originalBroken(): JsonObject {
  const doc = noOriginal();
  doc.imported_from = { format: "chara_card_v3", source: "json", original: "missing" };
  return doc;
}

const png = (doc: JsonObject) =>
  makePng([textChunk("aicc_id", String(doc.aicc_id)), cardChunk("ccv3", doc), cardChunk("chara", doc), textChunk("aicc-site-id", SITE_ID)]);

export function aiccFixtures(): Record<string, Uint8Array> {
  return {
    "no-original.aicc.png": png(noOriginal()),
    "original-unchanged.aicc.png": png(withOriginal().aicc),
    "original-edited.aicc.png": png(originalEdited()),
    "original-broken.aicc.png": png(originalBroken()),
  };
}

if (import.meta.main) {
  const dir = new URL("../../../../fixtures/apps/aicc/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(aiccFixtures())) writeFileSync(new URL(name, dir), bytes);
}
