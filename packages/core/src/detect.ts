import { dictOf, isObject, type JsonObject } from "./json.ts";
import { ReadError } from "./errors.ts";
import type { SourceForm } from "./model.ts";

export interface Detected {
  kind: "card" | "lorebook";
  form: SourceForm;
  specVersion: [number, number] | null;
}

/** 3.1's keys, recognised by presence (§13.1). depth_prompt and talkativeness don't count: applications write
 * them on V2 and V3 cards too (CHANGES_V4 §12). */
const V31_KEYS = ["localizations", "asset_info", "narration", "user_pov", "rating", "license"];

/** spec_version as two whole numbers (§3.2), or null when it can't be split. */
export function parseVersion(value: unknown): [number, number] | null {
  const m = typeof value === "string" ? /^\s*(\d{1,4})\.(\d{1,4})\s*$/.exec(value) : null;
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Agnai's native character (Agnai's isNativeCharacter) has all of these. */
const AGNAI_NATIVE = ["name", "persona", "greeting", "scenario", "sampleChat"];
/** A V1 card's fields: a file with any of them keeps its V1 form even when it carries textgen keys too. */
const V1_FIELDS = ["description", "personality", "scenario", "first_mes", "mes_example"];
const TEXTGEN = ["char_greeting", "world_scenario", "char_persona", "example_dialogue"];

/** Phase 7 §2.1: Agnai's, RisuAI's and Voxta's own files, by their markers. */
function otherApp(json: JsonObject): Omit<Detected, "specVersion"> | undefined {
  if (json.kind === "character" || AGNAI_NATIVE.every((k) => k in json)) return { kind: "card", form: "agnai-character" };
  if ("char_name" in json && TEXTGEN.some((k) => k in json) && !V1_FIELDS.some((k) => k in json)) return { kind: "card", form: "agnai-textgen" };
  if (json.kind === "memory" && Array.isArray(json.entries)) return { kind: "lorebook", form: "agnai-memory" };
  if (json.type === "risu" && Array.isArray(json.data)) return { kind: "lorebook", form: "risu-lorebook" };
  if (json.type === "risuModule") return { kind: "lorebook", form: "risu-module" };
  if (json.$type === "character") return { kind: "card", form: "voxta-character" };
  if (json.$type === "book") return { kind: "lorebook", form: "voxta-book" };
  return undefined;
}

export function detect(json: unknown): Detected {
  const notCard = () => new ReadError("no-card", "The file's JSON is not a character card or a lorebook.");
  if (!isObject(json)) throw notCard();
  // A spec of null is read as absent (§2.3; packages/CHOICES.md, "Versions").
  const spec = json.spec === null ? undefined : json.spec;
  const version = parseVersion(json.spec_version);
  const has31 = () => V31_KEYS.some((k) => k in dictOf(dictOf(json.data).extensions));
  switch (spec) {
    case "chara_card_v4":
      return { kind: "card", form: "v4", specVersion: version ?? [4, 0] };
    case "lorebook_v4":
      return { kind: "lorebook", form: "lorebook-v4", specVersion: version ?? [4, 0] };
    case "lorebook_v3":
      return { kind: "lorebook", form: "lorebook-v3", specVersion: version };
    case "chara_card_v3":
      return { kind: "card", form: has31() ? "v3+3.1" : "v3", specVersion: version };
    case "chara_card_v2":
      return { kind: "card", form: has31() ? "v2-labelled+3.1" : "v2", specVersion: version };
    case undefined: {
      // packages/CHOICES.md, "Versions": a card with no spec is V1 by its top-level name key, whatever its value.
      const named = Object.hasOwn(json, "name");
      // Appendix D: V1 fields at the top level and a data object as well: a reader uses data.
      if (named && isObject(json.data)) return { kind: "card", form: "v2", specVersion: null };
      // Another application's own file (phase 7 §2.1): each needs its own marker, so no earlier form is taken.
      const other = otherApp(json);
      if (other) return { ...other, specVersion: null };
      // A bare lorebook may have a name; a V1 card never has an entries list.
      if (Array.isArray(json.entries)) return { kind: "lorebook", form: "lorebook-v2", specVersion: null };
      // SillyTavern's World Info: an entries object, whatever its values hold (references/app-readers.md, ST-WI
      // step 1; the lift drops the values that aren't entries).
      if (isObject(json.entries)) return { kind: "lorebook", form: "st-world-info", specVersion: null };
      if (named) return { kind: "card", form: "v1", specVersion: null };
      if (isObject(json.data)) {
        throw new ReadError("no-card", "This looks like a card's data with no spec and no top-level name, so its version can't be told.");
      }
      throw notCard();
    }
    case "aicc_card":
      // Phase 13 §5: aicharactercards.com's own format. Its data is required: there is nothing else to read.
      if (!isObject(json.data)) throw new ReadError("no-card", "This AICC file has no card data.");
      return { kind: "card", form: "aicc-card", specVersion: version };
    default:
      throw notCard();
  }
}
