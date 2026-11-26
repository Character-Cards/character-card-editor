import { deepEqual, dictOf, listed, type Json, type JsonObject } from "../json.ts";

/** Phase 13 §4: the original an AICC document embeds against AICC's own reading of it, after undoing only what AICC
 * does on its own when it copies a card (§2). Pure: nothing is recorded here. */

const trimmed = (v: Json | undefined): string => (typeof v === "string" ? v.trim() : "");
const texts = (v: Json | undefined): string[] => listed(v).map((x) => trimmed(x));

/** Creator notes without AICC's upload line (§4): lines containing aicharactercards.com removed, blank runs collapsed, trimmed. */
export function notesForCompare(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !line.toLowerCase().includes("aicharactercards.com"))
    .join("\n")
    .replace(/\n(?:[ \t]*\n)+/g, "\n\n")
    .trim();
}

/** mes_example as AICC's list: split at <START> (any case), markers removed, parts trimmed, empties dropped. */
export function examplesForCompare(text: string): string[] {
  return text.split(/<START>/i).map((p) => p.trim()).filter((p) => p !== "");
}

/** Lorebook entries by keys, secondary_keys and content only, in order. */
export function entriesForCompare(entries: readonly unknown[]): { keys: string[]; secondary: string[]; content: string }[] {
  return entries.map((e) => {
    const o = dictOf(e);
    return { keys: texts(o.keys), secondary: texts(o.secondary_keys), content: trimmed(o.content) };
  });
}

/** The greetings as one list, empties dropped. */
const greetings = (d: JsonObject): string[] => [trimmed(d.first_mes), ...texts(d.alternate_greetings)].filter((g) => g !== "");

/** A card's depth prompt: its own `depth_prompt` field (3.1), else the one in extensions. */
export const depthPromptOf = (d: JsonObject): Json | undefined => d.depth_prompt ?? dictOf(d.extensions).depth_prompt;

/** The depth prompt's text, and its depth and role only when the text is non-empty. */
function depthPrompt(d: JsonObject): Json {
  const dp = dictOf(depthPromptOf(d));
  const prompt = trimmed(dp.prompt);
  return prompt === "" ? "" : { prompt, depth: dp.depth ?? null, role: dp.role ?? null };
}

/** Each compared field (V3 data names, `greetings` for first_mes with alternate_greetings) as its comparable value. */
const FIELDS: readonly (readonly [string, (d: JsonObject) => Json])[] = [
  ["name", (d) => trimmed(d.name)],
  ["description", (d) => trimmed(d.description)],
  ["appearance", (d) => trimmed(d.appearance)],
  ["personality", (d) => trimmed(d.personality)],
  ["scenario", (d) => trimmed(d.scenario)],
  ["greetings", greetings],
  ["group_only_greetings", (d) => texts(d.group_only_greetings)],
  ["mes_example", (d) => examplesForCompare(typeof d.mes_example === "string" ? d.mes_example : "")],
  ["system_prompt", (d) => trimmed(d.system_prompt)],
  ["post_history_instructions", (d) => trimmed(d.post_history_instructions)],
  ["creator", (d) => trimmed(d.creator)],
  ["creator_notes", (d) => notesForCompare(typeof d.creator_notes === "string" ? d.creator_notes : "")],
  ["character_version", (d) => trimmed(d.character_version)],
  ["tags", (d) => [...new Set(texts(d.tags))].sort()],
  ["nickname", (d) => trimmed(d.nickname)],
  ["depth_prompt", depthPrompt],
];

/** The V3 fields (data-level names) whose values differ after §4's normalisations; greetings compared as one list.
 * `book` true when the lorebook entries differ. */
export function differingFields(original: JsonObject, aiccRead: JsonObject): { fields: string[]; book: boolean } {
  const a = dictOf(original.data);
  const b = dictOf(aiccRead.data);
  const fields = FIELDS.filter(([, read]) => !deepEqual(read(a), read(b))).map(([name]) => name);
  const entries = (d: JsonObject) => entriesForCompare(listed(dictOf(d.character_book).entries));
  return { fields, book: !deepEqual(entries(a), entries(b)) };
}
