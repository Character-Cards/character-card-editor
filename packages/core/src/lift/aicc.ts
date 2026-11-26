import { parseVersion } from "../detect.ts";
import { clone, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";

const SPEC = "phase 13 §3";
const STEP = "aicc";
const FOLD = "aicc.fold";
const KEEP_IT = "Keep it in extensions.aicc only";

/** The V3 data being built, the AICC extras beside it, and the typed reads that record what they can't use. */
class Reader {
  readonly data: JsonObject = {};
  readonly ext: JsonObject = {};
  /** extensions.aicc; its `data` and `data.metadata` are always objects. */
  readonly aicc: JsonObject = {};
  readonly aiccData: JsonObject = {};
  readonly rec: Recorder;
  constructor(rec: Recorder) {
    this.rec = rec;
    this.aiccData.metadata = {};
    this.aicc.data = this.aiccData;
    this.ext.aicc = this.aicc;
    this.data.extensions = this.ext;
  }

  /** A wrong-typed value: read as absent, recorded, and kept under extensions.ccedit.original. `source` is the
   * value's path below the AICC document's root; `at` is the V4 pointer of what it would have filled. */
  wrong(source: string[], at: string, value: Json, what: string): void {
    keepOriginal(this.data, pointer(...source), clone(value));
    this.rec.add({ step: STEP, kind: "loss", path: at, before: value, after: undefined, specRef: "§2.3",
      message: `AICC's ${source.join(".")} wasn't ${what} and was read as absent; it is kept in extensions.ccedit.original.` });
  }

  /** A text, or undefined (null is absent; any other wrong value is recorded). */
  text(v: Json, source: string[], at: string): string | undefined {
    if (typeof v === "string") return v;
    if (v !== null) this.wrong(source, at, v, "text");
    return undefined;
  }

  list(v: Json, source: string[], at: string): string[] | undefined {
    if (Array.isArray(v) && v.every((x) => typeof x === "string")) return [...v] as string[];
    if (v !== null) this.wrong(source, at, v, "a list of texts");
    return undefined;
  }

  /** `data.<group>`'s object, or undefined (a wrong-typed group is recorded). */
  group(v: Json | undefined, name: string): JsonObject | undefined {
    if (v === undefined || v === null) return undefined;
    if (isObject(v)) return v;
    this.wrong(["data", name], `/data/extensions/aicc/data/${name}`, v, "an object");
    return undefined;
  }

  /** A value with no card home, kept in extensions.aicc.data at its own path. */
  extra(path: string[], value: Json): void {
    let at = this.aiccData;
    for (const seg of path.slice(0, -1)) {
      if (!isObject(at[seg])) own(at, seg, {});
      at = at[seg] as JsonObject;
    }
    own(at, path[path.length - 1]!, clone(value));
  }
}

/** Reads each key of `group` through its handler, or keeps it in extensions.aicc.data.<name>.<key>. */
function readGroup(r: Reader, group: JsonObject, name: string, handlers: Record<string, (v: Json) => void>): void {
  for (const [k, v] of Object.entries(group)) {
    if (Object.hasOwn(handlers, k)) handlers[k]!(v);
    else r.extra([name, k], v);
  }
}

/** An AICC 1.0 document (phase 13 §2) as the V3 card's `{ spec, spec_version, data }` the later lift steps upgrade
 * (§3). The background, the behaviour rules with the speech style, and the display name are folded into the card as
 * `aicc.fold` judgements (description, personality, nickname) whose alternative moves them back to
 * extensions.aicc; the folded values are in the returned card whatever the recorder does with the changes. */
export function aiccCardAsV3(json: JsonObject, rec: Recorder): JsonObject {
  const r = new Reader(rec);
  const { data, aicc } = r;
  rec.add({ step: STEP, kind: "mechanical", path: "", before: undefined, after: undefined, specRef: SPEC, message: "Read as an AICC card" });
  const version = parseVersion(json.spec_version);
  if (version?.[0] !== 1) {
    const shown = typeof json.spec_version === "string" ? json.spec_version : JSON.stringify(json.spec_version ?? null);
    rec.add({ step: STEP, kind: "info", path: "/data/extensions/aicc/spec_version", before: json.spec_version, after: undefined, specRef: SPEC,
      message: `AICC spec_version "${shown}" isn't 1.x; read as 1.0.` });
  }

  // The document's own keys other than spec and data.
  for (const [k, v] of Object.entries(json)) if (k !== "spec" && k !== "data") own(aicc, k, clone(v));

  const src = isObject(json.data) ? json.data : {};
  let background: string | undefined;
  let uiName: { value: Json; text: string | undefined } | undefined;
  const pers: PersonalityParts = {};
  const set = (field: string, v: string | string[] | undefined) => {
    if (v !== undefined) own(data, field, v);
  };
  for (const [k, v] of Object.entries(src)) {
    const at = (field: string) => `/data/${field}`;
    switch (k) {
      case "name": set("name", r.text(v, ["data", k], at("name"))); break;
      case "general_description": set("description", r.text(v, ["data", k], at("description"))); break;
      case "appearance": set("appearance", r.text(v, ["data", k], at("appearance"))); break;
      case "world_setting_context": set("scenario", r.text(v, ["data", k], at("scenario"))); break;
      case "background_history": background = r.text(v, ["data", k], at("description")); break;
      case "personality": {
        const g = r.group(v, k);
        if (g) readGroup(r, g, k, {
          core: (x) => set("personality", r.text(x, ["data", k, "core"], at("personality"))),
          behavior_rules: (x) => { pers.rules = { value: x, list: r.list(x, ["data", k, "behavior_rules"], at("personality")) }; },
          speech_style: (x) => { pers.speech = readSpeech(r, x); },
        });
        break;
      }
      case "dialogue": {
        const g = r.group(v, k);
        if (g) readGroup(r, g, k, {
          greetings: (x) => {
            const list = r.list(x, ["data", k, "greetings"], at("first_mes"));
            if (!list?.length) return;
            set("first_mes", list[0]);
            set("alternate_greetings", list.slice(1));
          },
          group_only_greetings: (x) => set("group_only_greetings", r.list(x, ["data", k, "group_only_greetings"], at("group_only_greetings"))),
          dialogue_examples: (x) => {
            const list = r.list(x, ["data", k, "dialogue_examples"], at("mes_example"));
            if (!list?.length) return;
            const after = list.map((e) => `<START>\n${e}`).join("\n");
            set("mes_example", after);
            rec.add({ step: STEP, kind: "mechanical", path: at("mes_example"), before: list, after, specRef: SPEC,
              message: "AICC's dialogue examples were joined with <START> markers." });
          },
        });
        break;
      }
      case "prompts": {
        const g = r.group(v, k);
        if (g) readGroup(r, g, k, {
          system_prompt: (x) => set("system_prompt", r.text(x, ["data", k, "system_prompt"], at("system_prompt"))),
          post_history_instructions: (x) => set("post_history_instructions", r.text(x, ["data", k, "post_history_instructions"], at("post_history_instructions"))),
          depth_prompt: (x) => depthPrompt(r, x),
        });
        break;
      }
      case "world": {
        const g = r.group(v, k);
        if (g) world(r, g);
        break;
      }
      case "metadata": {
        const g = r.group(v, k);
        if (g) readGroup(r, g, k, {
          creator: (x) => set("creator", r.text(x, ["data", k, "creator"], at("creator"))),
          notes: (x) => set("creator_notes", r.text(x, ["data", k, "notes"], at("creator_notes"))),
          version: (x) => set("character_version", r.text(x, ["data", k, "version"], at("character_version"))),
          tags: (x) => set("tags", r.list(x, ["data", k, "tags"], at("tags"))),
          char_ui_name: (x) => { uiName = { value: x, text: r.text(x, ["data", k, "char_ui_name"], at("nickname")) }; },
        });
        break;
      }
      default: r.extra([k], v);
    }
  }
  foldBackground(r, background);
  foldPersonality(r, pers);
  foldNickname(r, uiName);
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** The ADD ops that put values back into extensions.aicc.data. */
const addAicc = (path: string, value: Json): PatchOp => ({ op: "add", path: `/data/extensions/aicc/data${path}`, value: clone(value) });
const text = (v: Json | undefined): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);

/** Background history, appended to the description after a blank line (alone when the description is empty). */
function foldBackground(r: Reader, background: string | undefined): void {
  if (background === undefined) return;
  if (background === "") { r.extra(["background_history"], ""); return; }
  const before = text(r.data.description);
  const after = before === undefined ? background : `${before}\n\n${background}`;
  const had = r.data.description;
  own(r.data, "description", after);
  r.rec.add({ step: FOLD, kind: "judgement", path: "/data/description", before: before ?? (typeof had === "string" ? had : undefined), after, specRef: SPEC,
    message: "AICC's background history was added to the description.",
    alternatives: [{ label: KEEP_IT, apply: [setOrRemove("/data/description", had ?? ""), addAicc("/background_history", background)] }] });
}

interface SpeechStyle { value: Json; tone?: string | undefined; verbosity?: string | undefined; format?: string | undefined; patterns?: string[] | undefined; unknown: [string, Json][] }
interface PersonalityParts { rules?: { value: Json; list: string[] | undefined } | undefined; speech?: SpeechStyle | undefined }

function readSpeech(r: Reader, v: Json): SpeechStyle | undefined {
  if (!isObject(v)) {
    if (v !== null) r.wrong(["data", "personality", "speech_style"], "/data/personality", v, "an object");
    return undefined;
  }
  const p = ["data", "personality", "speech_style"];
  const out: SpeechStyle = { value: v, unknown: [] };
  for (const [k, x] of Object.entries(v)) {
    if (k === "tone" || k === "verbosity" || k === "format") out[k] = r.text(x, [...p, k], "/data/personality");
    else if (k === "patterns") out.patterns = r.list(x, [...p, k], "/data/personality");
    else out.unknown.push([k, x]);
  }
  return out;
}

/** The personality with the rules and speech style appended (phase 13 §3), or undefined when there is nothing to add. */
export function personalityWithFolds(core: string, rules: readonly string[], speech: Pick<SpeechStyle, "tone" | "verbosity" | "format" | "patterns">): string | undefined {
  const speechLines = [
    ...(speech.tone ? [`- Tone: ${speech.tone}`] : []),
    ...(speech.verbosity ? [`- Verbosity: ${speech.verbosity}`] : []),
    ...(speech.format ? [`- Format: ${speech.format}`] : []),
    ...(speech.patterns ?? []).map((p) => `- ${p}`),
  ];
  const blocks: string[] = [];
  if (rules.length) blocks.push(`Behaviour rules:\n${rules.map((x) => `- ${x}`).join("\n")}`);
  if (speechLines.length) blocks.push(`Speech style:\n${speechLines.join("\n")}`);
  if (!blocks.length) return undefined;
  return [...(core === "" ? [] : [core]), ...blocks].join("\n\n");
}

/** Behaviour rules and speech style: ONE judgement, since both rewrite the personality. */
function foldPersonality(r: Reader, p: PersonalityParts): void {
  const core = text(r.data.personality) ?? "";
  const after = personalityWithFolds(core, p.rules?.list ?? [], p.speech ?? {});
  if (after === undefined) {
    if (p.rules?.list) r.extra(["personality", "behavior_rules"], p.rules.list);
    if (p.speech) r.extra(["personality", "speech_style"], p.speech.value);
    return;
  }
  const had = r.data.personality;
  own(r.data, "personality", after);
  const source: JsonObject = {};
  if (p.rules?.list) source.behavior_rules = p.rules.list;
  if (p.speech) {
    source.speech_style = p.speech.value;
    for (const [k, x] of p.speech.unknown) r.extra(["personality", "speech_style", k], x);
  }
  const back: PatchOp[] = isObject(r.aiccData.personality)
    ? Object.entries(source).map(([k, x]) => addAicc(`/personality/${k}`, x))
    : [addAicc("/personality", source)];
  r.rec.add({ step: FOLD, kind: "judgement", path: "/data/personality", before: typeof had === "string" ? had : undefined, after, specRef: SPEC,
    message: "AICC's behaviour rules and speech style were added to the personality.",
    alternatives: [{ label: "Keep them in extensions.aicc only", apply: [setOrRemove("/data/personality", had ?? ""), ...back] }] });
}

/** The display name, read as the nickname. */
function foldNickname(r: Reader, n: { value: Json; text: string | undefined } | undefined): void {
  if (!n || n.text === undefined) return;
  if (n.text === "") { r.extra(["metadata", "char_ui_name"], ""); return; }
  own(r.data, "nickname", n.text);
  r.rec.add({ step: FOLD, kind: "judgement", path: "/data/nickname", before: undefined, after: n.text, specRef: SPEC,
    message: "AICC's display name was read as the nickname.",
    alternatives: [{ label: KEEP_IT, apply: [{ op: "remove", path: "/data/nickname" }, addAicc("/metadata/char_ui_name", n.text)] }] });
}

/** A depth prompt with text is the card's extensions.depth_prompt; one without is kept whole in extensions.aicc. */
function depthPrompt(r: Reader, v: Json): void {
  const path = ["prompts", "depth_prompt"];
  if (v === null) return;
  if (!isObject(v)) {
    r.wrong(["data", ...path], "/data/extensions/depth_prompt", v, "an object");
    return;
  }
  if (v.text !== undefined && v.text !== null && typeof v.text !== "string") {
    r.wrong(["data", ...path, "text"], "/data/extensions/depth_prompt/prompt", v.text, "text");
    const rest = Object.fromEntries(Object.entries(v).filter(([k]) => k !== "text"));
    if (Object.keys(rest).length) r.extra(path, rest);
    return;
  }
  if (typeof v.text !== "string" || v.text === "") {
    r.extra(path, v);
    return;
  }
  const out: JsonObject = { prompt: v.text };
  const rest: JsonObject = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "text") continue;
    if (k === "depth" && typeof x === "number") out.depth = x;
    else if (k === "role" && typeof x === "string") out.role = x;
    else if (k === "depth" || k === "role") {
      r.wrong(["data", ...path, k], `/data/extensions/depth_prompt/${k}`, x, k === "depth" ? "a number" : "text");
    } else own(rest, k, clone(x));
  }
  own(r.ext, "depth_prompt", out);
  if (Object.keys(rest).length) r.extra(path, rest);
}

/** The worldbook: its entries become the character book; a name with no entries stays in extensions.aicc. */
function world(r: Reader, g: JsonObject): void {
  let entries: Json[] = [];
  const got: { name?: string | undefined } = {};
  readGroup(r, g, "world", {
    worldbook_name: (x) => {
      got.name = r.text(x, ["data", "world", "worldbook_name"], "/data/character_book/name");
    },
    worldbook_entries: (x) => {
      if (Array.isArray(x)) entries = x;
      else if (x !== null) r.wrong(["data", "world", "worldbook_entries"], "/data/character_book/entries", x, "a list");
    },
  });
  if (entries.length) {
    const book: JsonObject = {};
    if (got.name !== undefined) book.name = got.name;
    book.entries = clone(entries);
    own(r.data, "character_book", book);
  } else if (got.name) r.extra(["world", "worldbook_name"], got.name);
}
