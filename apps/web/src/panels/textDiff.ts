export interface DiffPart { kind: "same" | "del" | "ins"; text: string }

/** Words and the whitespace between them, as separate tokens. */
export const tokenize = (s: string): string[] => s.match(/\s+|\S+/g) ?? [];

function push(parts: DiffPart[], kind: DiffPart["kind"], text: string): void {
  if (text === "") return;
  const last = parts[parts.length - 1];
  if (last && last.kind === kind) last.text += text;
  else parts.push({ kind, text });
}

/** A word-level diff of `a` → `b` (longest common subsequence of tokens). Above `limit` token pairs it gives up
 * on the middle part and shows it as one deletion and one insertion. Joining "same"+"del" gives `a`, "same"+"ins" gives `b`. */
export function wordDiff(a: string, b: string, limit = 4_000_000): DiffPart[] {
  const x = tokenize(a);
  const y = tokenize(b);
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) { endX--; endY--; }

  const parts: DiffPart[] = [];
  push(parts, "same", x.slice(0, start).join(""));
  const mx = x.slice(start, endX);
  const my = y.slice(start, endY);
  if (mx.length * my.length > limit) {
    push(parts, "del", mx.join(""));
    push(parts, "ins", my.join(""));
  } else {
    const n = mx.length;
    const m = my.length;
    const w = m + 1;
    // lcs[i * w + j] = LCS length of mx[i..] and my[j..]
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = mx[i] === my[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (mx[i] === my[j]) { push(parts, "same", mx[i]!); i++; j++; }
      else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) { push(parts, "del", mx[i]!); i++; }
      else { push(parts, "ins", my[j]!); j++; }
    }
    while (i < n) push(parts, "del", mx[i++]!);
    while (j < m) push(parts, "ins", my[j++]!);
  }
  push(parts, "same", x.slice(endX).join(""));
  return parts;
}
