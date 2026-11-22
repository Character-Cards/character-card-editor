import { isObject, type Json, type JsonObject } from "../../src/json.ts";

/** Remove ccedit from every extensions object, as the golden comparison does. */
export function withoutOwn(v: Json): Json {
  if (Array.isArray(v)) return v.map(withoutOwn);
  if (!isObject(v)) return v;
  const out: JsonObject = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "extensions" && isObject(x)) {
      const { ccedit: _own, ...rest } = x;
      out[k] = withoutOwn(rest);
    } else out[k] = withoutOwn(x);
  }
  return out;
}
