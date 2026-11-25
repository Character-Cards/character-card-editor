import { parseVersion } from "../detect.ts";
import { clone, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";

/** An AICC 1.0 document (phase 13 §2) as the V3 card the later lift steps upgrade (§3). (In Task 1 the background,
 * rules, speech style and display name stay in extensions.aicc; Task 2 adds their folds.) */

const SPEC = "phase 13 §3";
const STEP = "aicc";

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

/** An AICC document as a V3 card's `{ spec, spec_version, data }` (phase 13 §3). */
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
      case "personality": {
        const g = r.group(v, k);
        if (g) readGroup(r, g, k, { core: (x) => set("personality", r.text(x, ["data", k, "core"], at("personality"))) });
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
        });
        break;
      }
      default: r.extra([k], v);
    }
  }
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** A depth prompt with text is the card's extensions.depth_prompt; one without is kept whole in extensions.aicc. */
function depthPrompt(r: Reader, v: Json): void {
  const path = ["prompts", "depth_prompt"];
  if (v === null) return;
  if (!isObject(v)) {
    r.wrong(["data", ...path], "/data/extensions/depth_prompt", v, "an object");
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
  let name: string | undefined;
  readGroup(r, g, "world", {
    worldbook_name: (x) => {
      name = r.text(x, ["data", "world", "worldbook_name"], "/data/character_book/name");
    },
    worldbook_entries: (x) => {
      if (Array.isArray(x)) entries = x;
      else if (x !== null) r.wrong(["data", "world", "worldbook_entries"], "/data/character_book/entries", x, "a list");
    },
  });
  if (entries.length) {
    const book: JsonObject = {};
    if (name !== undefined) book.name = name;
    book.entries = clone(entries);
    own(r.data, "character_book", book);
  } else if (name) r.extra(["world", "worldbook_name"], name);
}
