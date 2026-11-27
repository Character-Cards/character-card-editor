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

interface Node {
  file: boolean;
  kids: Map<string, Node>;
}

/** A check, path by path, of whether a path uses an earlier one as a folder, or is a folder of an earlier one (`a` and
 * `a/b.png`, up to `assetPathKey`): extracted, one of the two can't be written. Returns why, or null. A trie of the
 * keys' segments, so a path costs its length. Seed it with the archive's card file names. */
export function folderClash(): (path: string) => string | null {
  const root: Node = { file: false, kids: new Map() };
  return (path) => {
    let n = root;
    for (const seg of assetPathKey(path).split("/")) {
      if (n.file) return "is used as a file and as a folder";
      let next = n.kids.get(seg);
      if (next === undefined) {
        next = { file: false, kids: new Map() };
        n.kids.set(seg, next);
      }
      n = next;
    }
    if (n.kids.size > 0) return "is used as a file and as a folder";
    n.file = true;
    return null;
  };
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
