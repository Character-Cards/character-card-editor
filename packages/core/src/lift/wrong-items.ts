// Phase 19: the early string-list budget (packages/CHOICES.md, "Loss reports", "Conversion, item limits"; the
// reference's v3.ts `wrongItems`, `refuseWrongItems`, `refuseWrongKeys`, RESULT.audit7 P4). A card whose `tags`, a
// greeting list or an entry's `keys` alone holds more items of the wrong type than a loss report holds would be
// reported item by item, each at its own index, past the budget: it is refused before it is copied and before a loss
// is built for any of them, so that such a card costs what parsing it cost.
import { isObject, type Json } from "../json.ts";
import { refuseLosses } from "../recorder.ts";

/** How many items of a list are reported when it is read as a list of strings: those that are no string and not
 * null. A number that isn't finite is read as null (CHOICES.md, "Conversion, numbers"), so it doesn't count either. */
export function wrongItems(list: readonly Json[]): number {
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (typeof x === "string" || x === null || x === undefined) continue;
    if (typeof x === "number" && !Number.isFinite(x)) continue;
    n++;
  }
  return n;
}

const STRING_LISTS = ["tags", "alternate_greetings", "group_only_greetings"];

/** Throws the loss budget's ReadError for a card (V1, V2 or V3, as read) that holds such a list. `schemaPass`: the V3
 * schema pass reads the card (appendixD, the reference's toV3), not §13.4 (the lift, toV4); the pass drops an entry
 * whose extensions is no object before it reads its keys, and reads a secondary_keys list too. */
export function refuseWrongItems(card: Json, schemaPass: boolean): void {
  const data = isObject(card) ? card.data : undefined;
  if (!isObject(data)) return;
  for (const k of STRING_LISTS) {
    const v = Object.hasOwn(data, k) ? data[k] : undefined;
    if (Array.isArray(v)) refuseLosses(wrongItems(v));
  }
  refuseWrongKeys(data.character_book, schemaPass);
}

/** refuseWrongItems for the entries of a lorebook: a card's character_book, or the data of a lorebook file. */
export function refuseWrongKeys(book: Json | undefined, schemaPass: boolean): void {
  if (!isObject(book) || !Array.isArray(book.entries)) return;
  for (const e of book.entries) {
    if (!isObject(e)) continue;
    if (schemaPass) {
      const x = e.extensions;
      if (x !== null && x !== undefined && !isObject(x)) continue;
      if (Array.isArray(e.secondary_keys)) refuseLosses(wrongItems(e.secondary_keys));
    }
    if (Array.isArray(e.keys)) refuseLosses(wrongItems(e.keys));
  }
}
