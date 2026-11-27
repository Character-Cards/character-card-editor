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
    if (DEVICE.test(seg.split(".")[0]!.replace(/ +$/, ""))) return "has a Windows device name";
  }
  const lower = foldAscii(path);
  if (lower === "card.json" || lower === "card_v4.json") return "is a card file of the archive";
  return null;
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
 * without a `%`. Any other value is not an embedded uri. The uri is checked as given and as a URL parser reads it
 * (leading and trailing C0 controls and spaces removed, every tab and line end removed); either refused is refused. */
export function unsafeEmbeddedUri(uri: unknown): string | null {
  if (typeof uri !== "string") return null;
  // eslint-disable-next-line no-control-regex
  return unsafeUri(uri) ?? unsafeUri(uri.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, "").replace(/[\t\n\r]/g, ""));
}

function unsafeUri(u: string): string | null {
  if (!/^embeded:/i.test(u)) return null;
  const rest = u.slice("embeded:".length);
  if (!rest.startsWith("//")) return "is not embeded:// followed by a path";
  if (rest.includes("%")) return "has a % (an escape could decode to .. or /)";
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
