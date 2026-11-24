/**
 * Stable keys for a list that changes under the editor (phase 4 §3.2.1): `before` and `after` are the items as
 * text (canonical JSON), `keys` the keys `before` had. An item equal to one before keeps that one's key, the first
 * unused match in order (a move, a delete, an undo of either); an item left over keeps the key of the leftover at
 * its own position (an edit in place); the rest get fresh keys.
 */
export function carryKeys(before: readonly string[], keys: readonly string[], after: readonly string[], fresh: () => string): string[] {
  const out: (string | undefined)[] = after.map(() => undefined);
  const used = new Set<number>();
  after.forEach((text, i) => {
    const j = before.findIndex((b, k) => !used.has(k) && b === text);
    if (j < 0) return;
    used.add(j);
    out[i] = keys[j];
  });
  after.forEach((_, i) => {
    if (out[i] !== undefined || i >= before.length || used.has(i)) return;
    used.add(i);
    out[i] = keys[i];
  });
  return out.map((k) => k ?? fresh());
}

/** The keys last given to a list, the texts they were for, and how many keys have been made. */
export interface Keyed { texts: readonly string[]; keys: readonly string[]; next: number }

/** `prev` for the new `texts`: the same object when nothing changed, else carryKeys' keys, fresh ones numbered on
 * from `prev.next` as `script-N`. Pure (writes nothing), so it can run while rendering. */
export function rekey(prev: Keyed, texts: readonly string[]): Keyed {
  if (texts.length === prev.texts.length && texts.every((t, i) => t === prev.texts[i])) return prev;
  let next = prev.next;
  const keys = carryKeys(prev.texts, prev.keys, texts, () => `script-${++next}`);
  return { texts, keys, next };
}
