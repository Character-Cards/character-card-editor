import { bodyText, parseRun } from "./decorator-run.ts";
import { INDEXED_LISTS, isObject, listed, type Json, type JsonObject } from "./json.ts";
import { fingerprint } from "./text.ts";

/** The text an entry translation is made from (V4 §8.6): the entry's content with its decorators removed (§9.1),
 * then, for each of its keys in order, a line feed and the key. */
export function entryBaseText(entry: JsonObject): string {
  const content = typeof entry.content === "string" ? bodyText(parseRun(entry.content)) : "";
  return content + listed(entry.keys).map((k) => `\n${typeof k === "string" ? k : ""}`).join("");
}

/** The `base_hash` an entry translation made from the entry as it is now carries (§8.6, §6.5). */
export const entryBaseHash = (entry: JsonObject): string => fingerprint(entryBaseText(entry));

/** The base field a `meta.base_hashes` key names (§6.5): a field of `data`, or a dotted path into one
 * (`user_pov.role`). */
export function baseField(data: JsonObject, key: string): Json | undefined {
  let cur: Json | undefined = data;
  for (const part of key.split(".")) cur = isObject(cur) && Object.hasOwn(cur, part) ? cur[part] : undefined;
  return cur;
}

/** The `meta.base_hashes` value for `key` made from the card as it is now (§6.5): the fingerprint of the base field,
 * or for `alternate_greetings` / `group_only_greetings` one fingerprint per greeting. */
export function cardBaseHash(data: JsonObject, key: string): string | string[] {
  const value = baseField(data, key);
  if ((INDEXED_LISTS as readonly string[]).includes(key)) return listed(value).map((g) => fingerprint(g));
  return fingerprint(value);
}
