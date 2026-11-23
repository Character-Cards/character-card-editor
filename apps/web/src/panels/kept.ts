import { deepEqual, getAt, isObject, pointer, type Change, type JsonObject } from "@ccedit/core";

export interface Kept { holder: string; key: string }

/** Where a loss's value was kept: the `extensions.ccedit.original` map (main §4.3) of the entry the change is in,
 * the book's, or the card's, under the key whose value equals the change's `before`. */
export function whereKept(card: JsonObject, kind: "card" | "lorebook", change: Change): Kept | undefined {
  const holders: string[] = [];
  const entry = /^(\/data(?:\/character_book)?\/entries\/\d+)(?:\/|$)/.exec(change.path);
  if (entry) holders.push(entry[1]!);
  if (kind === "card") holders.push(pointer("data", "character_book"));
  holders.push(pointer("data"));
  for (const h of holders) {
    const map = getAt(card, `${h}${pointer("extensions", "ccedit", "original")}`);
    if (!isObject(map)) continue;
    const keys = Object.keys(map);
    // Entry and book maps key their values relative to the holder ("/enabled"); the card's map is keyed by the source root.
    const relative = change.path.startsWith(`${h}/`) ? change.path.slice(h.length) : undefined;
    const exact = keys.find((k) => (k === relative || k === change.path) && deepEqual(map[k], change.before));
    const found = exact ?? keys.find((k) => deepEqual(map[k], change.before));
    if (found !== undefined) return { holder: `${h}${pointer("extensions", "ccedit", "original")}`, key: found };
  }
  return undefined;
}

/** The editor-facing name of a pointer: "/data/character_book/entries/0" → "data.character_book.entries[0]". */
export function readablePath(path: string): string {
  if (path === "") return "(the file)";
  if (!path.startsWith("/")) return path;
  return path.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce((out, seg) => (/^\d+$/.test(seg) ? `${out}[${seg}]` : out ? `${out}.${seg}` : seg), "");
}
