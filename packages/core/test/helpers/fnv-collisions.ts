// Phase 18 Task 2, fix round 1: 2^k strings that share a 32-bit FNV-1a hash (offset basis 0x811c9dc5) after a common
// prefix, by chaining birthday collisions of 6-character blocks: FNV-1a has no key and no finalisation, so
// h(p+a) = h(p+b) gives h(p+a+s) = h(p+b+s). Building 2^16 takes well under a second. Deterministic (seeded).
import { rng } from "./gen-cards.ts";

const step = (h: number, s: string): number => {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
};
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** The 32-bit FNV-1a hash of `s`. */
export const fnv1a = (s: string): number => step(0x811c9dc5, s);

/** 2^k suffixes, each 6k characters long, such that `prefix + suffix` has one FNV-1a hash for all of them. */
export function fnvCollisions(prefix: string, k: number, seed = 1): string[] {
  const r = rng(seed);
  let h = step(0x811c9dc5, prefix);
  const blocks: [string, string][] = [];
  for (let round = 0; round < k; round++) {
    const seen = new Map<number, string>();
    for (;;) {
      let s = "";
      for (let i = 0; i < 6; i++) s += ALPHABET[Math.floor(r() * ALPHABET.length)];
      const x = step(h, s);
      const other = seen.get(x);
      if (other !== undefined && other !== s) {
        blocks.push([other, s]);
        h = x;
        break;
      }
      seen.set(x, s);
    }
  }
  let out = [""];
  for (const [a, b] of blocks) out = out.flatMap((p) => [p + a, p + b]);
  return out;
}
