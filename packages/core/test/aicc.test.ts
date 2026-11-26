import { describe, expect, test } from "vitest";
import { applyDecisions, decisionKey } from "../src/decisions.ts";
import { applyPatch } from "../src/patch.ts";
import type { JsonObject } from "../src/json.ts";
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

/** The V4 doc with a change's first alternative applied (what rejecting it does). */
const rejected = (r: ReturnType<typeof liftJson>, path: string) => {
  const j = r.report.changes.find((c) => c.step === "aicc.fold" && c.path === path)!;
  return applyPatch(r.doc as JsonObject, j.alternatives![0]!.apply) as any;
};
const folds = (r: ReturnType<typeof liftJson>) => r.report.changes.filter((c) => c.step === "aicc.fold");

describe("AICC folds (phase 13 §3)", () => {
  test("background history folds into the description, as a judgement", () => {
    const r = liftJson(aiccDoc({ background_history: "Raised on the ferry." }));
    expect((r.doc.data as any).description).toBe("{{char}} keeps the lighthouse at Gull Point.\n\nRaised on the ferry.");
    const j = folds(r).find((c) => c.path === "/data/description")!;
    expect(j).toMatchObject({ kind: "judgement", message: "AICC's background history was added to the description.",
      before: "{{char}} keeps the lighthouse at Gull Point.", after: "{{char}} keeps the lighthouse at Gull Point.\n\nRaised on the ferry." });
    expect(j.alternatives![0]!.label).toBe("Keep it in extensions.aicc only");
    expect((r.doc.data as any).extensions.aicc.data.background_history).toBeUndefined();
    const out = rejected(r, "/data/description");
    expect(out.data.description).toBe("{{char}} keeps the lighthouse at Gull Point.");
    expect(out.data.extensions.aicc.data.background_history).toBe("Raised on the ferry.");
  });
  test("background alone when the description is empty", () => {
    const r = liftJson(aiccDoc({ general_description: "", background_history: "Raised on the ferry." }));
    expect((r.doc.data as any).description).toBe("Raised on the ferry.");
    expect(rejected(r, "/data/description").data.description).toBe("");
  });
  test("rejecting keeps the required description when the source had none", () => {
    const d = aiccDoc({ background_history: "B" });
    delete (d.data as any).general_description;
    const r = liftJson(d);
    expect((r.doc.data as any).description).toBe("B");
    expect(rejected(r, "/data/description").data.description).toBe("");
  });
  test("rejecting keeps the required personality when the source had no core", () => {
    const r = liftJson(aiccDoc({ personality: { behavior_rules: ["a"], speech_style: { tone: "", verbosity: "", format: "", patterns: [] } } }));
    expect((r.doc.data as any).personality).toBe("Behaviour rules:\n- a");
    expect(rejected(r, "/data/personality").data.personality).toBe("");
  });
  test("a reject decision replays the background fold", () => {
    const r = liftJson(aiccDoc({ background_history: "Raised on the ferry." }));
    const j = folds(r).find((c) => c.path === "/data/description")!;
    const out = applyDecisions(r.doc as JsonObject, r.report, { [decisionKey(j)]: { kind: "reject" } });
    expect((out.doc.data as any).description).toBe("{{char}} keeps the lighthouse at Gull Point.");
    expect((out.doc.data as any).extensions.aicc.data.background_history).toBe("Raised on the ferry.");
  });
  test("rules and speech style fold into the personality as one judgement", () => {
    const r = liftJson(aiccDoc({ personality: { core: "Dry.", behavior_rules: ["Never lies."],
      speech_style: { tone: "wry", verbosity: "", format: "", patterns: ["Answers with a question."] } } }));
    expect((r.doc.data as any).personality).toBe("Dry.\n\nBehaviour rules:\n- Never lies.\n\nSpeech style:\n- Tone: wry\n- Answers with a question.");
    const js = folds(r).filter((c) => c.path === "/data/personality");
    expect(js).toHaveLength(1);
    expect(js[0]).toMatchObject({ message: "AICC's behaviour rules and speech style were added to the personality.", before: "Dry." });
    expect(js[0]!.alternatives![0]!.label).toBe("Keep them in extensions.aicc only");
    expect((r.doc.data as any).extensions.aicc.data.personality).toBeUndefined();
    const out = rejected(r, "/data/personality");
    expect(out.data.personality).toBe("Dry.");
    expect(out.data.extensions.aicc.data.personality).toEqual({ behavior_rules: ["Never lies."],
      speech_style: { tone: "wry", verbosity: "", format: "", patterns: ["Answers with a question."] } });
  });
  test("speech style alone, with all three labelled parts; an empty core drops the leading blank line", () => {
    const r = liftJson(aiccDoc({ personality: { core: "", behavior_rules: [], speech_style: { tone: "t", verbosity: "v", format: "f", patterns: ["p"] } } }));
    expect((r.doc.data as any).personality).toBe("Speech style:\n- Tone: t\n- Verbosity: v\n- Format: f\n- p");
    const out = rejected(r, "/data/personality");
    expect(out.data.personality).toBe("");
    expect(out.data.extensions.aicc.data.personality.behavior_rules).toEqual([]);
  });
  test("rules alone keep the source speech style on rejection", () => {
    const r = liftJson(aiccDoc({ personality: { core: "Dry.", behavior_rules: ["a", "b"], speech_style: { tone: "", verbosity: "", format: "", patterns: [] } } }));
    expect((r.doc.data as any).personality).toBe("Dry.\n\nBehaviour rules:\n- a\n- b");
    expect(rejected(r, "/data/personality").data.extensions.aicc.data.personality.speech_style.tone).toBe("");
  });
  test("rejecting keeps other personality keys already in extensions.aicc", () => {
    const r = liftJson(aiccDoc({ personality: { core: "Dry.", behavior_rules: ["a"], quirks: ["q"] } }));
    const out = rejected(r, "/data/personality");
    expect(out.data.extensions.aicc.data.personality).toEqual({ quirks: ["q"], behavior_rules: ["a"] });
  });
  test("char_ui_name becomes the nickname, as a judgement", () => {
    const r = liftJson(aiccDoc({ metadata: { card_format: "AICC-Chat", char_ui_name: "Wren", creator: "", notes: "", version: "", tags: [] } }));
    expect((r.doc.data as any).nickname).toBe("Wren");
    const j = folds(r).find((c) => c.path === "/data/nickname")!;
    expect(j).toMatchObject({ kind: "judgement", before: undefined, after: "Wren", message: "AICC's display name was read as the nickname." });
    expect(j.alternatives![0]!.label).toBe("Keep it in extensions.aicc only");
    expect((r.doc.data as any).extensions.aicc.data.metadata.char_ui_name).toBeUndefined();
    const out = rejected(r, "/data/nickname");
    expect(out.data.nickname).toBeUndefined();
    expect(out.data.extensions.aicc.data.metadata.char_ui_name).toBe("Wren");
  });
  test("empty parts fold nothing, record nothing, and stay in extensions.aicc.data", () => {
    const r = liftJson(aiccDoc());
    expect(folds(r)).toEqual([]);
    const e = (r.doc.data as any);
    expect(e.nickname).toBeUndefined();
    expect(e.extensions.aicc.data).toMatchObject({ background_history: "", personality: { behavior_rules: [], speech_style: { tone: "", patterns: [] } },
      metadata: { char_ui_name: "" } });
  });
});

describe("AICC wrong types (phase 13 §3)", () => {
  test("a wrong-typed group is read as absent, recorded and kept", () => {
    const { doc, report } = liftJson(aiccDoc({ personality: "x" }));
    expect(report.changes.find((c) => c.kind === "loss" && c.step === "aicc")).toMatchObject({ path: "/data/extensions/aicc/data/personality" });
    expect((doc.data as any).extensions.ccedit.original["/data/personality"]).toBe("x");
  });
  test("worldbook_entries that isn't a list is recorded and kept", () => {
    const { doc, report } = liftJson(aiccDoc({ world: { worldbook_name: "W", worldbook_entries: "nope" } }));
    expect(report.changes.find((c) => c.kind === "loss" && c.path === "/data/character_book/entries")).toBeDefined();
    expect((doc.data as any).extensions.ccedit.original["/data/world/worldbook_entries"]).toBe("nope");
    expect((doc.data as any).character_book).toBeUndefined();
  });
  test("a wrong-typed depth_prompt field is recorded", () => {
    const a = liftJson(aiccDoc({ prompts: { system_prompt: "", post_history_instructions: "", depth_prompt: { text: "hi", depth: "4", role: "system" } } }));
    expect(a.report.changes.find((c) => c.kind === "loss" && c.path === "/data/extensions/depth_prompt/depth")).toBeDefined();
    const b = liftJson(aiccDoc({ prompts: { system_prompt: "", post_history_instructions: "", depth_prompt: { text: 5, depth: 4, role: "system" } } }));
    expect(b.report.changes.find((c) => c.kind === "loss" && c.path === "/data/extensions/depth_prompt/prompt")).toBeDefined();
    expect((b.doc.data as any).depth_prompt).toBeUndefined();
    expect((b.doc.data as any).extensions.ccedit.original["/data/prompts/depth_prompt/text"]).toBe(5);
  });
});

describe("AICC alternatives keep the lift's macro case fixes", () => {
  const DESC = "{{Char}} keeps the lamp for {{User}}.";
  test("rejecting the background fold restores the case-fixed description", () => {
    const r = liftJson(aiccDoc({ general_description: DESC, background_history: "Raised on the ferry." }));
    expect((r.doc.data as any).description).toBe("{{char}} keeps the lamp for {{user}}.\n\nRaised on the ferry.");
    expect(r.report.changes.some((c) => c.step === "macro-tidy.case" && c.path === "/data/description")).toBe(true);
    expect(rejected(r, "/data/description").data.description).toBe("{{char}} keeps the lamp for {{user}}.");
  });
  test("rejecting the personality fold restores the case-fixed personality", () => {
    const r = liftJson(aiccDoc({ personality: { core: DESC, behavior_rules: ["Never lies."],
      speech_style: { tone: "", verbosity: "", format: "", patterns: [] } } }));
    expect((r.doc.data as any).personality).toBe("{{char}} keeps the lamp for {{user}}.\n\nBehaviour rules:\n- Never lies.");
    expect(rejected(r, "/data/personality").data.personality).toBe("{{char}} keeps the lamp for {{user}}.");
  });
  test("without extras nothing is case-fixed, and rejecting restores the text as written", () => {
    const r = liftJson(aiccDoc({ general_description: DESC, background_history: "Raised on the ferry." }), { extras: false });
    expect((r.doc.data as any).description).toBe(`${DESC}\n\nRaised on the ferry.`);
    expect(rejected(r, "/data/description").data.description).toBe(DESC);
  });
});
