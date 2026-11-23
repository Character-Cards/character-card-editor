import { isObject, own, string, type Json, type JsonObject } from "../json.ts";
import { languageTag } from "../text.ts";

const POV_TAGS: readonly (readonly [string, string])[] = [["female pov", "female"], ["male pov", "male"]];
const POV_ANY = "any pov";
const ALL_POV = [...POV_TAGS.map(([t]) => t), POV_ANY];

/** pov_tags: the tags a user_pov's genders gives. */
export function povTags(pov: Json | undefined): string[] {
  const genders = isObject(pov) ? pov.genders : undefined;
  if (!Array.isArray(genders)) return [];
  const tags = POV_TAGS.filter(([, g]) => genders.includes(g)).map(([t]) => t);
  return tags.length ? tags : genders.length ? [] : [POV_ANY];
}

/** read_pov (§13.3): user_pov with the point-of-view tags compared as 3.1 says; undefined when there is none. */
export function readPov(tags: readonly string[], pov: Json | undefined): JsonObject | undefined {
  const low = tags.map((t) => t.trim().toLowerCase());
  const current = isObject(pov) ? { ...pov } : undefined;
  const held = new Set(ALL_POV.filter((t) => low.includes(t)));
  const given = new Set(povTags(current));
  if (!held.size || (held.size === given.size && [...held].every((t) => given.has(t)))) return current;
  const named = POV_TAGS.filter(([t]) => held.has(t)).map(([, g]) => g);
  const was = current && Array.isArray(current.genders) ? current.genders : [];
  const genders: Json[] = named.length ? [...named, ...(was.includes("nonbinary") ? ["nonbinary"] : [])] : [];
  return { ...(current ?? {}), genders };
}

/** lifted_notes (§13.2 step 4): locales from a creator_notes_multilingual map, and the text for the card's own
 * language (`ownLang`, a primary subtag; "" for none). */
export function liftedNotes(notes: JsonObject, ownLang: string): { locales: JsonObject; shown: string | undefined } {
  const locales: JsonObject = {};
  let shown: string | undefined;
  for (const [code, text] of Object.entries(notes)) {
    const tag = languageTag(code);
    if (!tag || !string(text)) continue;
    if (ownLang && tag.toLowerCase() === ownLang.toLowerCase()) shown = string(text);
    else own(locales, tag, { creator_notes: text });
  }
  return { locales, shown };
}
