import { rpackEncode } from "../../src/container/rpack.ts";

const u32le = (n: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, true);
  return out;
};

/** A `.risum` as RisuAI writes one: 111, 0, the length and RPack-encoded JSON `{module, type}` (pretty-printed,
 * `module` first), then each file marked 1 with its length and RPack-encoded bytes, then 0. Each listed asset's uri
 * is left empty, as RisuAI's export leaves it. */
export function writeRisum(module: Record<string, unknown>, files: readonly Uint8Array[] = []): Uint8Array {
  const rows = Array.isArray(module.assets) ? module.assets.map((r) => (Array.isArray(r) && r.length > 2 ? [r[0], "", ...r.slice(2)] : r)) : undefined;
  const json = JSON.stringify({ module: rows ? { ...module, assets: rows } : module, type: "risuModule" }, null, 2);
  const packed = rpackEncode(new TextEncoder().encode(json));
  const parts: Uint8Array[] = [new Uint8Array([111, 0]), u32le(packed.length), packed];
  for (const f of files) parts.push(new Uint8Array([1]), u32le(f.length), rpackEncode(f));
  parts.push(new Uint8Array([0]));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
