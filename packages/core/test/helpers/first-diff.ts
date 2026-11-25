/** The first place two JSON values differ (`toStrictEqual` semantics on JSON: key order does not matter), as a JSON
 * Pointer ("(root)" for the values themselves), with each side's value there. Keys are visited in sorted order. */
export function firstDiff(a: unknown, b: unknown, at = ""): { pointer: string; ccedit: unknown; reference: unknown } | null {
  if (Object.is(a, b)) return null;
  const here = { pointer: at === "" ? "(root)" : at, ccedit: a, reference: b };
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return here;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length || i >= b.length) return { pointer: `${at}/${i}`, ccedit: a[i], reference: b[i] };
      const d = firstDiff(a[i], b[i], `${at}/${i}`);
      if (d) return d;
    }
    return null;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(ao), ...Object.keys(bo)])].sort();
  for (const k of keys) {
    const p = `${at}/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`;
    if (!Object.hasOwn(ao, k) || !Object.hasOwn(bo, k)) return { pointer: p, ccedit: Object.hasOwn(ao, k) ? ao[k] : "(absent)", reference: Object.hasOwn(bo, k) ? bo[k] : "(absent)" };
    const d = firstDiff(ao[k], bo[k], p);
    if (d) return d;
  }
  return null;
}
