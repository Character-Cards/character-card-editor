// The asset-path rule of the reference (packages/CHOICES.md, "CHARX, asset paths"; fixtures/spec/write/charx-paths.json).
// Writers refuse what this refuses; readers keep the asset and note it.

/** Windows device names, which name a device in any folder and with any extension (`aux.png`). */
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$)$/i;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** A to Z folded to a to z, and nothing else (not toLowerCase: U+017F and the Kelvin sign are not ASCII letters). */
const foldAscii = (s: string): string => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

function unsafeForm(path: string): string | null {
  if (path.includes("\\")) return "has a backslash";
  if (/[\p{Cc}\p{Cf}]/u.test(path)) return "has a control or format character";
  if (path.includes(":")) return "has a colon (a Windows drive or an NTFS stream)";
  if (/[<>"|?*]/.test(path)) return "has a character Windows can't put in a name (< > \" | ? *)";
  for (const seg of path.split("/")) {
    if (seg === "" || seg === "." || seg === "..") return "has an empty, . or .. segment";
    if (seg.endsWith(".") || seg.endsWith(" ")) return "has a segment ending in a dot or a space";
    // The part before the first `.`, less the spaces that end it, found with an index loop: `/ +$/` starts anew at
    // every space of a run that isn't at the end, so a long run cost its length squared (the reference's audit6 H2).
    const dot = seg.indexOf(".");
    let end = dot < 0 ? seg.length : dot;
    while (end > 0 && seg.charCodeAt(end - 1) === 0x20) end--;
    // The longest device name, CONOUT$, has 7 characters.
    if (end <= 7 && DEVICE.test(seg.slice(0, end))) return "has a Windows device name";
  }
  const lower = foldAscii(path);
  if (lower === "card.json" || lower === "card_v4.json") return "is a card file of the archive";
  if (shortCardName(lower)) return "is a Windows short (8.3) name of a card file of the archive";
  return null;
}

const isDigit = (c: number): boolean => c >= 0x30 && c <= 0x39;

/** Whether a path (A to Z folded) is a card file's Windows short (8.3) name at the root, `card~1.jso` or `card_v~1.jso`:
 * the reference's `^card(_v)?~[0-9]+(\.[^/]*)?$`, with an index loop (packages/CHOICES.md, "CHARX, asset paths"). */
function shortCardName(lower: string): boolean {
  let i = lower.startsWith("card_v~") ? 7 : lower.startsWith("card~") ? 5 : -1;
  if (i < 0) return false;
  const digits = i;
  while (i < lower.length && isDigit(lower.charCodeAt(i))) i++;
  if (i === digits) return false;
  return i === lower.length || (lower.charCodeAt(i) === 0x2e && !lower.includes("/", i));
}

/** Why an asset path is refused, or null when it is accepted (the NFKC form is held to the same rule). */
export function unsafeAssetPath(path: string): string | null {
  if (LONE_SURROGATE.test(path)) return "has a lone surrogate";
  const own = unsafeForm(path);
  if (own !== null) return own;
  const compat = path.normalize("NFKC");
  if (compat === path) return null;
  const viaCompat = unsafeForm(compat);
  return viaCompat === null ? null : `${viaCompat} once normalised (NFKC)`;
}

/** Two asset paths with the same key are the same file on a case-insensitive or normalising file system: the path in
 * NFC, upper-cased then lower-cased with the full Unicode mappings (so `ς` and `σ` meet), in NFC again. */
export function assetPathKey(path: string): string {
  return path.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");
}

/** What a writer says of a path that is used as a file and as a folder. */
export const FOLDER_CLASH = "is used as a file and as a folder";

interface Open {
  prefix: string;
  members: number[];
  groupMin: number;
  descMin: number;
  ancMin: number;
}

/** For each path, whether it clashes with an earlier one: one is a folder of the other (`a` and `a/b.png`, up to
 * `assetPathKey`), so extracted, one of the two can't be written. The later path of each such pair is marked. The keys
 * are sorted once with `/` lowest, so every path under a folder comes right after it, and one pass with a stack of
 * open folders finds every pair (as the reference's folderClashes). Pass the archive's card file names first. */
export function folderClashes(paths: readonly string[]): boolean[] {
  const n = paths.length;
  // `/` becomes "\u0000\u0001" and a NUL "\u0000\u0002": an injective form in which a folder's separator sorts lowest.
  const keys = paths.map((p) => assetPathKey(p).replace(/\u0000/g, "\u0000\u0002").replace(/\//g, "\u0000\u0001"));
  const order = keys.map((_, i) => i).sort((x, y) => (keys[x]! < keys[y]! ? -1 : keys[x]! > keys[y]! ? 1 : x - y));
  const marks: boolean[] = new Array<boolean>(n).fill(false);
  const stack: Open[] = [];
  const close = (): void => {
    const f = stack.pop()!;
    for (const m of f.members) if (m > f.descMin) marks[m] = true; // a folder of an earlier path
    const up = stack[stack.length - 1];
    if (up !== undefined) up.descMin = Math.min(up.descMin, f.descMin, f.groupMin);
  };
  for (let s = 0; s < n; ) {
    const k = keys[order[s]!]!;
    const members: number[] = [];
    let groupMin = Infinity;
    for (; s < n && keys[order[s]!] === k; s++) {
      members.push(order[s]!);
      groupMin = Math.min(groupMin, order[s]!);
    }
    while (stack.length > 0 && !k.startsWith(stack[stack.length - 1]!.prefix)) close();
    const ancMin = stack.length > 0 ? stack[stack.length - 1]!.ancMin : Infinity;
    for (const m of members) if (m > ancMin) marks[m] = true; // under an earlier path used as a file
    stack.push({ prefix: `${k}\u0000\u0001`, groupMin, members, descMin: Infinity, ancMin: Math.min(ancMin, groupMin) });
  }
  while (stack.length > 0) close();
  return marks;
}

/** Why an asset `uri` is refused, or null: `embeded:` in any letter case must be `//` and a path that is accepted,
 * without a `%` or a `#`. Any other value is not an embedded uri. The uri is checked as given and as a URL parser
 * reads it (leading and trailing C0 controls and spaces removed, every tab and line end removed); either refused is
 * refused. */
export function unsafeEmbeddedUri(uri: unknown): string | null {
  if (typeof uri !== "string") return null;
  // The ends are found with index loops: `[\x00-\x20]+$` starts anew at every space of a run inside the uri, so a long
  // run cost its length squared (the reference's audit6 H2).
  let from = 0;
  let to = uri.length;
  while (from < to && uri.charCodeAt(from) <= 0x20) from++;
  while (to > from && uri.charCodeAt(to - 1) <= 0x20) to--;
  const parsed = uri.slice(from, to).replace(/[\t\n\r]/g, "");
  return unsafeUri(uri) ?? (parsed === uri ? null : unsafeUri(parsed));
}

function unsafeUri(u: string): string | null {
  if (!/^embeded:/i.test(u)) return null;
  const rest = u.slice("embeded:".length);
  if (!rest.startsWith("//")) return "is not embeded:// followed by a path";
  if (rest.includes("%")) return "has a % (an escape could decode to .. or /)";
  // A URL parser ends the path at `#`: `embeded://card_v4.json#.png` would name the card file.
  if (rest.includes("#")) return "has a # (a URL parser ends the path there)";
  return unsafeAssetPath(rest.slice(2));
}

const typedArrayTag = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)!.get!;

/** Whether `x` is a Uint8Array (a Buffer too, and one from another realm): branded through the TypedArray tag getter,
 * which a `Symbol.toStringTag` property of the value's own can't spoof. */
export function isBytes(x: unknown): x is Uint8Array {
  try {
    return typedArrayTag.call(x) === "Uint8Array";
  } catch {
    return false;
  }
}

/** A getter of a built-in prototype: it reads its receiver's internal slot, and throws for a value without one. */
const slot = (proto: object, key: string): ((this: unknown) => unknown) => Object.getOwnPropertyDescriptor(proto, key)!.get! as (this: unknown) => unknown;
const VIEWS = [Object.getPrototypeOf(Uint8Array.prototype) as object, DataView.prototype]
  .map((p) => ({ buffer: slot(p, "buffer"), offset: slot(p, "byteOffset"), length: slot(p, "byteLength") }));
const BUFFERS = [ArrayBuffer.prototype, ...(typeof SharedArrayBuffer === "function" ? [SharedArrayBuffer.prototype] : [])].map((p) => slot(p, "byteLength"));

/**
 * Bytes as the readers take them (packages/CHOICES.md, "Byte inputs"; the reference's bytesView): a Uint8Array (from
 * any realm) as it is, another typed array or a DataView as the bytes it covers, an ArrayBuffer (shared too) whole;
 * anything else is undefined. Each is told by its internal slots, read through the built-in getters, so neither a
 * `Symbol.toStringTag` nor a `buffer` or `byteLength` property of its own can make a value pass or change what it covers
 * (isBytes, phase 17).
 */
export function bytesView(x: unknown): Uint8Array | undefined {
  if (typeof x !== "object" || x === null) return undefined;
  if (isBytes(x)) return x;
  for (const view of VIEWS) {
    try {
      return new Uint8Array(view.buffer.call(x) as ArrayBuffer, view.offset.call(x) as number, view.length.call(x) as number);
    } catch {
      // not this kind of view, or a detached one
    }
  }
  for (const length of BUFFERS) {
    try {
      length.call(x);
      return new Uint8Array(x as ArrayBuffer);
    } catch {
      // not this kind of buffer
    }
  }
  return undefined;
}
