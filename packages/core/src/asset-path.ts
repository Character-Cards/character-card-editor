// The asset-path rule of the reference (packages/CHOICES.md, "CHARX, asset paths"; fixtures/spec/write/charx-paths.json).
// Writers refuse what this refuses; readers keep the asset and note it.

/** Windows device names, which name a device in any folder and with any extension (`aux.png`). */
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** A to Z folded to a to z, and nothing else (not toLowerCase: U+017F and the Kelvin sign are not ASCII letters). */
const foldAscii = (s: string): string => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

function unsafeForm(path: string): string | null {
  if (path.includes("\\")) return "has a backslash";
  if (/[\p{Cc}\p{Cf}]/u.test(path)) return "has a control or format character";
  if (path.includes(":")) return "has a colon (a Windows drive or an NTFS stream)";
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

/** Two asset paths with the same key are the same file on a case-insensitive or normalising file system. */
export function assetPathKey(path: string): string {
  return foldAscii(path.normalize("NFC"));
}

/** Why an asset `uri` is refused, or null: `embeded:` in any letter case must be `//` and a path that is accepted,
 * without a `%`. Any other value is not an embedded uri. */
export function unsafeEmbeddedUri(uri: unknown): string | null {
  if (typeof uri !== "string" || !/^embeded:/i.test(uri)) return null;
  const rest = uri.slice("embeded:".length);
  if (!rest.startsWith("//")) return "is not embeded:// followed by a path";
  if (rest.includes("%")) return "has a % (an escape could decode to .. or /)";
  return unsafeAssetPath(rest.slice(2));
}
