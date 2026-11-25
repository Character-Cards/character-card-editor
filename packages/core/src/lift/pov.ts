import { isObject, own, type Json, type JsonObject } from "../json.ts";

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

/** lifted_notes (§13.2 step 4; packages/CHOICES.md, "`creator_notes_multilingual`"): locales from a
 * creator_notes_multilingual map, each key as it is, and the text for the card's own language (`ownLang`, the primary
 * subtag of the card's `language`; undefined when it has none). The key equal to that subtag, compared without regard
 * to case, gives the text shown; any other key whose value is a string that isn't empty makes a locale. */
export function liftedNotes(notes: JsonObject, ownLang: string | undefined): { locales: JsonObject; shown: string | undefined } {
  const locales: JsonObject = {};
  let shown: string | undefined;
  const primary = ownLang?.toLowerCase();
  for (const [tag, text] of Object.entries(notes)) {
    if (typeof text !== "string") continue;
    if (primary !== undefined && tag.toLowerCase() === primary) shown = text;
    else if (text !== "") own(locales, tag, { creator_notes: text });
  }
  return { locales, shown };
}
