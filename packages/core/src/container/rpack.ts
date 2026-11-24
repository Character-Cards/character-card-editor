/**
 * RPack: the byte substitution RisuAI's module files use (phase 7 §2.2). Each byte is replaced through one 256-entry
 * table; decoding uses its inverse. The table is `rpack-table.json`, derived clean-room and released into ccedit
 * (see `rpack-table.md`); never RisuAI's own map or code.
 */
import table from "./rpack-table.json" with { type: "json" };

let tables: { encode: Uint8Array; decode: Uint8Array } | undefined;

/** The two tables, checked once: 256 bytes each, and each the other's inverse. */
function rpackTables(): { encode: Uint8Array; decode: Uint8Array } {
  if (tables) return tables;
  const raw = table as { encode: unknown; decode: unknown };
  const bytes = (v: unknown): Uint8Array | undefined =>
    Array.isArray(v) && v.length === 256 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? Uint8Array.from(v as number[]) : undefined;
  const encode = bytes(raw.encode);
  const decode = bytes(raw.decode);
  if (!encode || !decode || !encode.every((e, n) => decode[e] === n)) throw new Error("container/rpack-table.json is damaged");
  tables = { encode, decode };
  return tables;
}

const substitute = (bytes: Uint8Array, by: Uint8Array): Uint8Array => {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = by[bytes[i]!]!;
  return out;
};

/** RPack-encoded bytes → the plain bytes. */
export function rpackDecode(bytes: Uint8Array): Uint8Array {
  return substitute(bytes, rpackTables().decode);
}

/** Plain bytes → RPack-encoded (tests and fixtures; ccedit never writes a module). */
export function rpackEncode(bytes: Uint8Array): Uint8Array {
  return substitute(bytes, rpackTables().encode);
}
