import { baseField, dictOf, entryBaseHash, fingerprint, getAt, isObject, listed, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { setDeep } from "../ops.ts";

/** V4 §6.2: the translatable fields of a card, by their `base_hashes` key (a dot for a field inside an object). */
export const CARD_FIELDS: readonly { key: string; label: string; long: boolean }[] = [
  { key: "name", label: "Name", long: false },
  { key: "nickname", label: "Nickname", long: false },
  { key: "description", label: "Description", long: true },
  { key: "personality", label: "Personality", long: true },
  { key: "scenario", label: "Scenario", long: true },
  { key: "first_mes", label: "First message", long: true },
  { key: "mes_example", label: "Example messages", long: true },
  { key: "system_prompt", label: "System prompt", long: true },
  { key: "post_history_instructions", label: "Post-history instructions", long: true },
  { key: "creator_notes", label: "Creator notes", long: true },
  { key: "appearance", label: "Appearance", long: true },
  { key: "user_pov.role", label: "User's role", long: false },
  { key: "depth_prompt.prompt", label: "Depth prompt", long: true },
  { key: "voice.accent", label: "Accent", long: false },
  { key: "voice.description", label: "Voice description", long: false },
];
export const GREETING_LISTS: readonly { key: "alternate_greetings" | "group_only_greetings"; label: string }[] = [
  { key: "alternate_greetings", label: "Alternate greeting" },
  { key: "group_only_greetings", label: "Group greeting" },
];

/** Where a card's locale fields live. */
export const localeSegs = (tag: string, ...rest: (string | number)[]): (string | number)[] => ["data", "localizations", tag, ...rest];
export const localePointer = (tag: string, ...rest: (string | number)[]): string => pointer(...localeSegs(tag, ...rest));
/** A locale's own fields stay when emptied: the locale (data, localizations, tag) is never pruned. */
export const LOCALE_KEEP = 3;

/** "Not translated", "no fingerprint" (unknown state, V4 §6.5), "up to date" or "out of date". */
export type TranslationState = "none" | "untracked" | "current" | "stale";

function state(translated: boolean, hash: Json | undefined, now: string): TranslationState {
  // V4 §6.5 and the stale-translation rule: a fingerprint that differs from the base text now is out of date, whether
  // or not the translation itself is empty.
  if (typeof hash === "string" && hash !== "") return hash === now ? "current" : "stale";
  return translated ? "untracked" : "none";
}

/** The state of a card locale's field `key` (not a greeting list). */
export function fieldState(data: JsonObject, loc: JsonObject, key: string): TranslationState {
  const value = baseField(loc, key);
  const hashes = dictOf(dictOf(loc.meta).base_hashes);
  return state(typeof value === "string" && value !== "", hashes[key], fingerprint(baseField(data, key)));
}

/** The state of greeting `index` of a card locale's list `key`. */
export function greetingState(data: JsonObject, loc: JsonObject, key: string, index: number): TranslationState {
  const value = listed(loc[key])[index];
  const hash = listed(dictOf(dictOf(loc.meta).base_hashes)[key])[index];
  return state(typeof value === "string" && value !== "", hash, fingerprint(listed(data[key])[index]));
}

/** "Mark as up to date" (one op): record the fingerprint of the base text now for `key` (and greeting `index`). */
export function markCardOps(card: JsonObject, tag: string, key: string, index?: number): PatchOp[] {
  const data = dictOf(card.data);
  // meta requires origin: without it (now, in the fresh card) there is nothing to record into.
  const origin = dictOf(dictOf(dictOf(data.localizations)[tag]).meta).origin;
  if (typeof origin !== "string" || origin === "") return [];
  const hashPath = localeSegs(tag, "meta", "base_hashes", key);
  if (index === undefined) return setDeep(card, hashPath, fingerprint(baseField(data, key)), LOCALE_KEEP);
  const now = listed(getAt(card, pointer(...hashPath))).map((h) => (typeof h === "string" ? h : ""));
  while (now.length <= index) now.push("");
  now[index] = fingerprint(listed(data[key])[index]);
  return setDeep(card, hashPath, now, LOCALE_KEEP);
}

/** A translated greeting list with item `index` set (empty strings stand for "not translated"; trailing ones are
 * dropped, and an all-empty list is removed). */
export function greetingOps(card: JsonObject, tag: string, key: string, index: number, value: string): PatchOp[] {
  const now = listed(getAt(card, localePointer(tag, key))).map((g) => (typeof g === "string" ? g : ""));
  while (now.length <= index) now.push("");
  now[index] = value;
  while (now.length && now[now.length - 1] === "") now.pop();
  return setDeep(card, localeSegs(tag, key), now.length ? now : undefined, LOCALE_KEEP);
}

/** A lorebook entry translation's state (V4 §8.6: `base_hash` against the entry's content and keys now). */
export function entryState(entry: JsonObject, loc: JsonObject): TranslationState {
  const translated = ["content", "name", "comment"].some((k) => typeof loc[k] === "string" && loc[k] !== "")
    || listed(loc.keys).length > 0 || listed(loc.additional_keys).length > 0;
  return state(translated, loc.base_hash, entryBaseHash(entry));
}

/** The locale keys of an object's `localizations`, in order. */
export const localeTags = (holder: JsonObject): string[] => (isObject(holder.localizations) ? Object.keys(holder.localizations) : []);

/** A tag the user typed, checked (core languageTag) against the tags there are (compared without case, V4 §6.2) and
 * the base language: the tag in its usual case, or why it can't be added. */
export function checkNewTag(typed: string, taken: readonly string[], base: string | undefined, normalise: (t: string) => string | null): { tag: string } | { problem: string } {
  const tag = normalise(typed);
  if (tag === null) return { problem: `"${typed.trim()}" isn't a language tag (such as fr, pt-BR or zh-Hant).` };
  if (taken.some((t) => t.toLowerCase() === tag.toLowerCase())) return { problem: `There is already a ${tag} locale.` };
  if (base !== undefined && base.toLowerCase() === tag.toLowerCase()) return { problem: `${tag} is the base language: the base fields are that locale.` };
  return { tag };
}

/** A fingerprint the lint rule can flag but no field of the tab shows: a `base_hashes` key that is no translatable field,
 * or a greeting fingerprint beyond the base list. `path` is the rule's diagnostic path. */
export interface OtherFingerprint { key: string; index?: number; path: string; value: string }

export function otherFingerprints(data: JsonObject, tag: string, loc: JsonObject): OtherFingerprint[] {
  const known = new Set(CARD_FIELDS.map((f) => f.key));
  const out: OtherFingerprint[] = [];
  for (const [key, hash] of Object.entries(dictOf(dictOf(loc.meta).base_hashes))) {
    if (GREETING_LISTS.some((g) => g.key === key)) {
      const base = listed(data[key]);
      listed(hash).forEach((h, i) => {
        if (i >= base.length && typeof h === "string" && h !== "") out.push({ key, index: i, path: localePointer(tag, key, i), value: h });
      });
    } else if (!known.has(key)) {
      out.push({ key, path: localePointer(tag, ...key.split(".")), value: typeof hash === "string" ? hash : JSON.stringify(hash) });
    }
  }
  return out;
}

/** "Remove fingerprint": the entry from `base_hashes` (a greeting's array slot is blanked, trailing blanks dropped). */
export function removeFingerprintOps(card: JsonObject, tag: string, key: string, index?: number): PatchOp[] {
  const hashPath = localeSegs(tag, "meta", "base_hashes");
  if (index === undefined) return setDeep(card, [...hashPath, key], undefined, LOCALE_KEEP);
  const now = listed(getAt(card, pointer(...hashPath, key))).map((h) => (typeof h === "string" ? h : ""));
  if (index >= now.length) return [];
  now[index] = "";
  while (now.length && now[now.length - 1] === "") now.pop();
  return setDeep(card, [...hashPath, key], now.length ? now : undefined, LOCALE_KEEP);
}
