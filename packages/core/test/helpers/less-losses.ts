// The round trip of an export case without roundtrip.json (fixtures/spec/README.md, "Export cases";
// references/v3-export.md, "The round trip", rules 1 and 2): the input with its loss report applied, labelled 4.0.
import { isObject, type Json, type JsonObject } from "../../src/json.ts";
import { parsePointer } from "../../src/patch.ts";

/** The four greeting lists, where a dropped item becomes "" and nothing moves. */
const isGreetings = (segs: string[]): boolean => {
  const last = segs.at(-1);
  if (last !== "alternate_greetings" && last !== "group_only_greetings") return false;
  return (segs.length === 2 && segs[0] === "data") || (segs.length === 4 && segs[0] === "data" && segs[1] === "localizations");
};

/** The value written for a `changed` pointer: talkativeness and rating as the V3 card has them, an asset's name as the export wrote it. */
function written(segs: string[], expected: JsonObject): Json {
  const ext = ((expected.data as JsonObject).extensions ?? {}) as JsonObject;
  const at = segs.join("/");
  if (at === "data/talkativeness") return ext.talkativeness!;
  if (at === "data/rating") return ext.rating!;
  if (segs[1] === "assets" && (segs[3] === "name" || segs[3] === "variant_of")) {
    const asset = ((expected.data as JsonObject).assets as JsonObject[] | undefined)?.[Number(segs[2])];
    const value = asset?.[segs[3]];
    if (value === undefined) return "main"; // a variant_of moves to asset_info in V3; the reference writes `main`
    return value;
  }
  throw new Error(`no written value known for a changed /${at}`);
}

/**
 * `input` less its `losses`: each `dropped` value removed (a list item spliced out, highest index first, except in the
 * greeting lists, where it becomes ""), each `changed` value set to what was written, and `spec_version` "4.0". Every
 * pointer is resolved on the input before anything is removed, so a pointer inside a value removed whole does nothing.
 */
export function lessLosses(input: JsonObject, losses: { pointer: string; kind: string }[], expected: JsonObject): JsonObject {
  const out = structuredClone(input);
  const splices = new Map<Json[], Set<number>>();
  const deletes: [JsonObject, string][] = [];
  for (const loss of losses) {
    const segs = parsePointer(loss.pointer);
    const last = segs.pop()!;
    let parent: Json | undefined = out;
    for (const s of segs) parent = Array.isArray(parent) ? parent[Number(s)] : isObject(parent) ? parent[s] : undefined;
    if (loss.kind === "changed") {
      (parent as JsonObject)[last] = written([...segs, last], expected);
    } else if (Array.isArray(parent)) {
      if (isGreetings(segs)) parent[Number(last)] = "";
      else splices.set(parent, (splices.get(parent) ?? new Set()).add(Number(last)));
    } else if (isObject(parent)) deletes.push([parent, last]);
  }
  for (const [obj, key] of deletes) delete obj[key];
  for (const [list, at] of splices) for (const i of [...at].sort((a, b) => b - a)) list.splice(i, 1);
  out.spec_version = "4.0";
  return out;
}
