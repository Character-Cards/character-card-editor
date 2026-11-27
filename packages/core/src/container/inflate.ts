// A raw deflate decoder (RFC 1951) that refuses what zlib refuses, so ccedit and the reference read the same archives
// (packages/CHOICES.md, "CHARX, damaged archives"). The notice below is a legal comment (/*!), so the bundlers keep it
// in the CLI bundle and the web app.
/*! ccedit's deflate decoder (packages/core/src/container/inflate.ts) is ported from character-card-specs,
packages/ts/core/src/charx.ts (inflateAtMost, huffman, fixed), at commit cbab27a, under the MIT License:

MIT License

Copyright (c) 2026 the character-card-specs contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. */
//
// It refuses
// - a stored block whose NLEN isn't the complement of LEN;
// - a code-length code that is incomplete or over-subscribed, and a literal/length or distance code that is
//   over-subscribed, or incomplete unless it is a single code of one bit;
// - more than 286 length or 30 distance codes, a missing end-of-block code, a bad repeat in the code lengths;
// - the length symbols 286 and 287, the distance codes 30 and 31, a distance past the output, and a stream that ends
//   before its final block.
// The messages are zlib's, as the reference gives them. The output never grows past the declared size: decoding stops
// as soon as a block would take it there, so a deflate bomb costs at most its declared size (the zip limits in safe.ts
// bound the declared sizes).

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
  4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const FAST_BITS = 9;

/** A canonical Huffman code: the count of codes of each length, the symbols in code order, and a lookup table of
 * the codes up to `bits` long, which is the longest code's length or FAST_BITS if that is less (each entry the
 * symbol << 4 | the length, or -1). `offs` is working space for building it. */
interface Huffman { count: Uint16Array; offs: Uint16Array; symbol: Uint16Array; fast: Int32Array; bits: number }

/** The tables of a code of up to `symbols` symbols, for `huffman` to fill, any number of times. */
const tables = (symbols: number): Huffman => ({
  count: new Uint16Array(16), offs: new Uint16Array(16), symbol: new Uint16Array(symbols),
  fast: new Int32Array(1 << FAST_BITS), bits: 0,
});

/** A damaged deflate stream; the message is zlib's. */
export class InflateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InflateError";
  }
}

/**
 * Builds a code in `h` from the symbols `syms[from..to)`, in increasing order, whose code lengths are `lens[from..to)`
 * (a length 0 is no code); each symbol is taken less `base`. `incomplete` is "single" (only one code of one bit may be
 * incomplete) or "refuse". The tables are the caller's, filled again for each block, and the lookup table is filled
 * only as far as the longest code needs: a stream of empty dynamic blocks, 90 bits each, then costs no new arrays per
 * block. ccedit's changes to the reference's code, which give the same bytes and errors (inflate.test.ts compares
 * them): a dynamic block gives only its symbols that have a code, so a block's cost follows its codes, not the 286 + 30
 * lengths it may declare (most of them 0 in an empty block); and a block whose lengths are the block before's uses its
 * codes again (inflateAtMost), so 96 MB of empty dynamic blocks take a few seconds, not the reference's 14.
 */
function huffman(h: Huffman, syms: ArrayLike<number>, lens: ArrayLike<number>, from: number, to: number, base: number, incomplete: "single" | "refuse"): Huffman {
  const { count, offs, symbol, fast } = h;
  count.fill(0);
  for (let i = from; i < to; i++) count[lens[i]!]!++;
  count[0] = 0;
  let left = 1;
  let max = 0;
  for (let len = 1; len <= 15; len++) {
    left = left * 2 - count[len]!;
    if (left < 0) throw new InflateError("over-subscribed code");
    if (count[len]! > 0) max = len;
  }
  if (left > 0 && max > 0 && (incomplete === "refuse" || max !== 1)) throw new InflateError("incomplete code");
  if (max === 0 && incomplete === "refuse") throw new InflateError("incomplete code");
  offs[1] = 0;
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len]! + count[len]!;
  for (let i = from; i < to; i++) if (lens[i]! !== 0) symbol[offs[lens[i]!]!++] = syms[i]! - base;
  // No code is longer than `max`, so a table indexed by `bits` bits tells as much as one indexed by FAST_BITS.
  const bits = Math.min(max, FAST_BITS);
  fast.fill(-1, 0, 1 << bits);
  let code = 0;
  let k = 0;
  for (let len = 1; len <= bits; len++) {
    for (let j = 0; j < count[len]!; j++, k++, code++) {
      let r = 0; // the code's bits reversed: the stream sends a code's first bit first
      for (let b = 0; b < len; b++) r |= ((code >> b) & 1) << (len - 1 - b);
      for (let fill = r; fill < 1 << bits; fill += 1 << len) fast[fill] = (symbol[k]! << 4) | len;
    }
    code <<= 1;
  }
  h.bits = bits;
  return h;
}

let fixedCodes: [Huffman, Huffman] | undefined;
function fixed(): [Huffman, Huffman] {
  if (fixedCodes === undefined) {
    const lit = new Uint8Array(288);
    lit.fill(8, 0, 144);
    lit.fill(9, 144, 256);
    lit.fill(7, 256, 280);
    lit.fill(8, 280, 288);
    const dist = new Uint8Array(32).fill(5);
    fixedCodes = [huffman(tables(288), EVERY, lit, 0, 288, 0, "single"), huffman(tables(32), EVERY, dist, 0, 32, 0, "single")];
  }
  return fixedCodes;
}

/** The symbols 0 to 287 in order, for a code given by the lengths of all its symbols. */
const EVERY = Uint16Array.from({ length: 288 }, (_, i) => i);

/** Whether `a[0..n)` and `b[0..n)` hold the same numbers. */
function sameItems(a: ArrayLike<number>, b: ArrayLike<number>, n: number): boolean {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Inflates raw deflate data whose declared size is `size`. Returns `null` once the output would pass `size`, without
 * decoding the rest. A damaged stream, one that ends early among them, throws InflateError; one that ends short of
 * `size` gives what it holds. The output grows by doubling up to `size`, then is copied once to its real length.
 */
export function inflateAtMost(data: Uint8Array, size: number): Uint8Array | null {
  let pos = 0;
  let buf = 0;
  let cnt = 0;
  const need = (n: number): void => {
    while (cnt < n) {
      if (pos >= data.length) throw new InflateError("unexpected end of compressed data");
      buf |= data[pos++]! << cnt;
      cnt += 8;
    }
  };
  const bits = (n: number): number => {
    need(n);
    const v = buf & ((1 << n) - 1);
    buf >>>= n;
    cnt -= n;
    return v;
  };
  let out = new Uint8Array(Math.min(size, 1 << 16));
  let n = 0;
  const room = (k: number): boolean => {
    if (n + k > size) return false;
    if (n + k > out.length) {
      const bigger = new Uint8Array(Math.min(size, Math.max(n + k, out.length * 2)));
      bigger.set(out.subarray(0, n));
      out = bigger;
    }
    return true;
  };
  const decode = (h: Huffman): number => {
    while (cnt < 15 && pos < data.length) {
      buf |= data[pos++]! << cnt;
      cnt += 8;
    }
    const e = h.fast[buf & ((1 << h.bits) - 1)]!;
    if (e >= 0 && (e & 15) <= cnt) {
      buf >>>= e & 15;
      cnt -= e & 15;
      return e >> 4;
    }
    let code = 0; // canonical decoding, a bit at a time (puff.c)
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const c = h.count[len]!;
      if (code - c < first) return h.symbol[index + (code - first)]!;
      index += c;
      first = (first + c) << 1;
      code <<= 1;
    }
    throw new InflateError("invalid code");
  };
  // A dynamic block's three codes and its code lengths, made at the first such block and used again by every later one.
  // `at` and `lens` hold the symbols that have a code (an index into the hlit + hdist lengths) and their lengths, in
  // order. The `…Built` copies are what the codes were last built from: a block that gives the same lengths as the one
  // before uses its codes as they are, so a run of like blocks costs no build each.
  let dyn: {
    cl: Uint8Array; at: Uint16Array; lens: Uint8Array; clCode: Huffman; lit: Huffman; dist: Huffman;
    clBuilt: Uint8Array; atBuilt: Uint16Array; lensBuilt: Uint8Array; hasCl: boolean; hasCodes: boolean;
    hlit: number; literal: number; coded: number;
  } | undefined;
  for (let last = 0; !last;) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      // Stored: to the next byte boundary, then LEN and NLEN; the whole bytes already in the buffer go back.
      buf >>>= cnt & 7;
      cnt -= cnt & 7;
      pos -= cnt >> 3;
      buf = 0;
      cnt = 0;
      if (pos + 4 > data.length) throw new InflateError("unexpected end of compressed data");
      const len = data[pos]! | (data[pos + 1]! << 8);
      const nlen = data[pos + 2]! | (data[pos + 3]! << 8);
      if (len !== (~nlen & 0xffff)) throw new InflateError("invalid stored block lengths");
      pos += 4;
      if (pos + len > data.length) throw new InflateError("unexpected end of compressed data");
      if (!room(len)) return null;
      out.set(data.subarray(pos, pos + len), n);
      n += len;
      pos += len;
      continue;
    }
    let lit: Huffman;
    let dist: Huffman;
    if (type === 1) [lit, dist] = fixed();
    else if (type === 2) {
      const hlit = bits(5) + 257;
      const hdist = bits(5) + 1;
      const hclen = bits(4) + 4;
      if (hlit > 286 || hdist > 30) throw new InflateError("too many length or distance symbols");
      dyn ??= {
        cl: new Uint8Array(19), at: new Uint16Array(286 + 30), lens: new Uint8Array(286 + 30),
        clCode: tables(19), lit: tables(286), dist: tables(30),
        clBuilt: new Uint8Array(19), atBuilt: new Uint16Array(286 + 30), lensBuilt: new Uint8Array(286 + 30),
        hasCl: false, hasCodes: false, hlit: 0, literal: 0, coded: 0,
      };
      const { cl, at, lens } = dyn;
      cl.fill(0);
      for (let i = 0; i < hclen; i++) cl[CODE_ORDER[i]!] = bits(3);
      if (!dyn.hasCl || !sameItems(cl, dyn.clBuilt, 19)) {
        dyn.hasCl = false;
        huffman(dyn.clCode, EVERY, cl, 0, 19, 0, "refuse");
        dyn.clBuilt.set(cl);
        dyn.hasCl = true;
      }
      const clCode = dyn.clCode;
      const total = hlit + hdist;
      // `coded` symbols have a code, `literal` of them below hlit; `prev` is the last length read, which 16 repeats.
      let coded = 0;
      let literal = 0;
      let prev = 0;
      let end = false;
      for (let i = 0; i < total;) {
        const sym = decode(clCode);
        let len: number;
        let rep: number;
        if (sym < 16) {
          len = sym;
          rep = 1;
        } else if (sym === 16) {
          if (i === 0) throw new InflateError("invalid bit length repeat");
          len = prev;
          rep = 3 + bits(2);
        } else {
          len = 0;
          rep = sym === 17 ? 3 + bits(3) : 11 + bits(7);
        }
        if (i + rep > total) throw new InflateError("invalid bit length repeat");
        if (len !== 0) {
          for (const stop = i + rep; i < stop; i++) {
            at[coded] = i;
            lens[coded++] = len;
            if (i < hlit) literal++;
            if (i === 256) end = true;
          }
        } else i += rep;
        prev = len;
      }
      if (!end) throw new InflateError("invalid code -- missing end-of-block");
      const same = dyn.hasCodes && dyn.hlit === hlit && dyn.literal === literal && dyn.coded === coded &&
        sameItems(at, dyn.atBuilt, coded) && sameItems(lens, dyn.lensBuilt, coded);
      if (!same) {
        dyn.hasCodes = false;
        huffman(dyn.lit, at, lens, 0, literal, 0, "single");
        huffman(dyn.dist, at, lens, literal, coded, hlit, "single");
        dyn.atBuilt.set(at.subarray(0, coded));
        dyn.lensBuilt.set(lens.subarray(0, coded));
        dyn.hlit = hlit;
        dyn.literal = literal;
        dyn.coded = coded;
        dyn.hasCodes = true;
      }
      lit = dyn.lit;
      dist = dyn.dist;
    } else throw new InflateError("invalid block type");
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) {
        if (!room(1)) return null;
        out[n++] = sym;
        continue;
      }
      if (sym === 256) break;
      if (sym > 285) throw new InflateError("invalid literal/length code");
      const len = LENGTH_BASE[sym - 257]! + bits(LENGTH_EXTRA[sym - 257]!);
      const ds = decode(dist);
      if (ds > 29) throw new InflateError("invalid distance code");
      const d = DIST_BASE[ds]! + bits(DIST_EXTRA[ds]!);
      if (d > n) throw new InflateError("invalid distance too far back");
      if (!room(len)) return null;
      for (let j = 0; j < len; j++, n++) out[n] = out[n - d]!;
    }
  }
  return out.slice(0, n);
}
