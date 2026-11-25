import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { aiccDoc, aiccEntry } from "./helpers/aicc-docs.ts";

const data = (doc: object) => liftJson(doc).doc.data as Record<string, unknown>;
const aicc = (doc: object) => (data(doc).extensions as any).aicc;

describe("AICC, no original (phase 13 §3)", () => {
  test("is read as an AICC card", () => {
    const { report } = liftJson(aiccDoc());
    expect(report.form).toBe("aicc-card");
    expect(report.changes[0]).toMatchObject({ step: "aicc", kind: "mechanical", path: "", message: "Read as an AICC card" });
  });
  test("plain text fields", () => {
    const d = data(aiccDoc({
      appearance: "Tall.", prompts: { system_prompt: "SYS", post_history_instructions: "PHI", depth_prompt: { text: "", depth: 4, role: "system" } },
      metadata: { card_format: "AICC-Chat", char_ui_name: "", creator: "me", notes: "N", version: "2.1", tags: ["a", "b"] },
    }));
    expect(d).toMatchObject({
      name: "Wren Calder", description: "{{char}} keeps the lighthouse at Gull Point.", appearance: "Tall.",
      personality: "Dry, patient, curious.", scenario: "{{user}} arrives by the last ferry.",
      system_prompt: "SYS", post_history_instructions: "PHI", creator: "me", creator_notes: "N", character_version: "2.1", tags: ["a", "b"],
    });
  });
  test("greetings split into first_mes and alternate_greetings", () => {
    const d = data(aiccDoc({ dialogue: { greetings: ["one", "two", "three"], dialogue_examples: [], group_only_greetings: ["g"] } }));
    expect(d.first_mes).toBe("one");
    expect(d.alternate_greetings).toEqual(["two", "three"]);
    expect(d.group_only_greetings).toEqual(["g"]);
  });
  test("a first empty greeting stays first_mes", () => {
    const d = data(aiccDoc({ dialogue: { greetings: ["", "two"], dialogue_examples: [], group_only_greetings: [] } }));
    expect(d.first_mes).toBe("");
    expect(d.alternate_greetings).toEqual(["two"]);
  });
  test("examples become mes_example blocks", () => {
    const { doc, report } = liftJson(aiccDoc({ dialogue: { greetings: ["hi"], dialogue_examples: ["{{char}}: a", "{{char}}: b"], group_only_greetings: [] } }));
    expect((doc.data as any).mes_example).toBe("<START>\n{{char}}: a\n<START>\n{{char}}: b");
    expect(report.changes.filter((c) => c.step === "aicc").map((c) => c.message))
      .toEqual(["Read as an AICC card", "AICC's dialogue examples were joined with <START> markers."]);
  });
  test("a depth prompt with text maps; an empty one is kept in extensions.aicc", () => {
    expect(data(aiccDoc({ prompts: { system_prompt: "", post_history_instructions: "", depth_prompt: { text: "Stay in character.", depth: 2, role: "system" } } })).depth_prompt)
      .toEqual({ prompt: "Stay in character.", depth: 2, role: "system" });
    expect(aicc(aiccDoc()).data.prompts.depth_prompt).toEqual({ text: "", depth: 4, role: "system" });
  });
  test("worldbook entries become the character book", () => {
    const d = data(aiccDoc({ world: { worldbook_name: "Gull Point", worldbook_entries: [aiccEntry(0, ["lamp"], "The lamp is old.")] } }));
    expect((d.character_book as any).name).toBe("Gull Point");
    expect((d.character_book as any).entries[0].content).toContain("The lamp is old.");
  });
  test("unmapped keys are kept in extensions.aicc", () => {
    expect(aicc(aiccDoc({}, { org: { tags: ["x"] } }))).toMatchObject({
      id: "c0ffee00-0000-4000-8000-000000000001", aicc_id: "c0ffee00-0000-4000-8000-000000000002",
      aicc_version: { id: 7, number: 1 }, org: { tags: ["x"] }, spec_version: "1.0", data: { metadata: { card_format: "AICC-Chat" } },
    });
  });
  test("the folds wait for task 2: background, rules, speech style and display name stay in extensions.aicc.data", () => {
    const doc = aiccDoc({
      background_history: "Born at sea.",
      personality: { core: "Dry.", behavior_rules: ["Never lie"], speech_style: { tone: "calm", verbosity: "", format: "", patterns: ["Hm."] } },
      metadata: { card_format: "AICC-Chat", char_ui_name: "Wren", creator: "", notes: "", version: "", tags: [] },
    });
    const e = aicc(doc);
    expect(e.data.background_history).toBe("Born at sea.");
    expect(e.data.personality.behavior_rules).toEqual(["Never lie"]);
    expect(e.data.personality.speech_style.patterns).toEqual(["Hm."]);
    expect(e.data.metadata.char_ui_name).toBe("Wren");
    expect(data(doc).personality).toBe("Dry.");
  });
  test("extensions.aicc.data and .metadata are always objects; unknown keys are kept", () => {
    const e = aicc({ spec: "aicc_card", data: { name: "A", mystery: 1, dialogue: { extra: [1] } }, other: true });
    expect(e.data).toMatchObject({ mystery: 1, dialogue: { extra: [1] } });
    expect(e.data.metadata).toEqual({});
    expect(e.other).toBe(true);
  });
  test("a spec_version other than 1.x adds an info change", () => {
    const { report } = liftJson(aiccDoc({}, { spec_version: "2.0" }));
    expect(report.changes[1]).toMatchObject({ step: "aicc", kind: "info", message: "AICC spec_version \"2.0\" isn't 1.x; read as 1.0." });
    expect(liftJson(aiccDoc({}, { spec_version: "1.4" })).report.changes.some((c) => c.kind === "info" && c.step === "aicc")).toBe(false);
  });
  test("a wrong-typed value is read as absent, with a loss, and kept", () => {
    const { doc, report } = liftJson(aiccDoc({ dialogue: { greetings: "hi", dialogue_examples: [], group_only_greetings: [] } }));
    const d = doc.data as any;
    expect(d.first_mes).toBe("");
    expect(report.changes.find((c) => c.kind === "loss" && c.step === "aicc")).toMatchObject({ path: "/data/first_mes" });
    expect(d.extensions.ccedit.original["/data/dialogue/greetings"]).toBe("hi");
  });
});
