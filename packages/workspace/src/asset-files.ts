import { assetFolder, isObject, listed, NameMap, NameSet, Recorder, safePath, type Binaries, type Change, type JsonObject } from "@ccedit/core";
import type { CardRecord } from "./types.ts";

/** The largest asset file the Assets tab takes (the limit the core reader has for a whole archive, §4.4). */
export const ASSET_FILE_LIMIT = 512 * 1024 * 1024;

const EMBEDDED = "embeded://";

/** V4 §7.1: what an absent `assets` means. */
export const DEFAULT_ICON: JsonObject = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };

/** The card's assets (an item that isn't an object reads as an empty one); an absent list reads as V4 §7.1's
 * default icon. */
export const assetsOf = (card: JsonObject): JsonObject[] => {
  const data = isObject(card.data) ? card.data : {};
  if (!Array.isArray(data.assets)) return [{ ...DEFAULT_ICON }];
  return listed(data.assets).map((a) => (isObject(a) ? a : {}));
};

/** The URIs the card's assets refer to. URIs and file keys come from files and may be long: they are kept in NameSets
 * and NameMaps here (core's name-map.ts), where a long one costs its length (phase 19). */
export const referenced = (card: JsonObject): NameSet =>
  new NameSet(assetsOf(card).map((a) => a.uri).filter((u): u is string => typeof u === "string"));

/** A file name split into a safe base and a lowercase extension ("unknown" when there is none, V4 §7.7). */
export function splitName(fileName: string): { base: string; ext: string } {
  const bare = fileName.slice(fileName.lastIndexOf("/") + 1);
  const dot = bare.lastIndexOf(".");
  const rawExt = dot > 0 ? bare.slice(dot + 1).toLowerCase() : "";
  const ext = /^[a-z0-9]+$/.test(rawExt) ? rawExt : "unknown";
  const base = dot > 0 ? bare.slice(0, dot) : bare;
  return { base: base.trim() || "asset", ext };
}

/** `embeded://assets/<type>/<folder>/<name>.<ext>` (§4.3, as the lift names files), made safe with core safePath and
 * made unique against `taken` with -2, -3, … before the extension. */
export function assetKey(type: string, base: string, ext: string, taken: { has(key: string): boolean }): string {
  const folder = assetFolder(ext);
  const name = safePath(`${base}.${ext}`).replace(/\//g, "_") || `asset.${ext}`;
  const wanted = `${EMBEDDED}assets/${safePath(type).replace(/\//g, "_") || "other"}/${folder}/${name}`;
  if (!taken.has(wanted)) return wanted;
  const dot = wanted.lastIndexOf(".");
  const cut = dot > wanted.lastIndexOf("/") + 1 ? dot : wanted.length;
  for (let n = 2; ; n++) {
    const candidate = `${wanted.slice(0, cut)}-${n}${wanted.slice(cut)}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Keys of `record.assetFiles` that no asset refers to now: let go of by the Assets tab. */
export function releasedFiles(record: CardRecord, binaries?: Binaries): string[] {
  const files = Array.isArray(record.assetFiles) ? record.assetFiles.filter((k): k is string => typeof k === "string") : [];
  const used = referenced(record.card);
  return [...new NameSet(files)].filter((k) => !used.has(k) && (binaries === undefined || binaries.assets.has(k)));
}

/** The loss an export records for each released file (it isn't written; the workspace still has it). */
export function releasedLosses(record: CardRecord, binaries?: Binaries): Change[] {
  const rec = new Recorder();
  for (const key of releasedFiles(record, binaries)) {
    rec.add({ step: "write.released", kind: "loss", path: key, before: key, after: undefined, specRef: "phase 3 §5.1",
      message: `The file ${key} belongs to an asset that was removed or replaced in the editor, so the export leaves it out. Undo in the editor brings the asset back.` });
  }
  return rec.changes;
}

/** `binaries` without the released files: what an export writes. */
export function withoutReleased(record: CardRecord, binaries: Binaries): Binaries {
  const released = new NameSet(releasedFiles(record, binaries));
  return { ...binaries, assets: new NameMap([...binaries.assets].filter(([k]) => !released.has(k))) };
}

/** `record.assetFiles` with `keys` added. */
export const withAssetFiles = (record: CardRecord, ...keys: (string | undefined)[]): string[] =>
  [...new NameSet([...(record.assetFiles ?? []), ...keys.filter((k): k is string => k !== undefined && k.startsWith(EMBEDDED))])];

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const MAGIC: Record<string, (b: Uint8Array) => boolean> = {
  png: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8,
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8,
  gif: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46,
  webp: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45,
};

/** An info Change when `bytes` don't look like a `.ext` file (only png, jpg, gif and webp are told apart). */
export function contentMismatch(ext: string, bytes: Uint8Array, key: string): Change[] {
  const looks = MAGIC[ext];
  if (!looks || looks(bytes)) return [];
  const rec = new Recorder();
  rec.add({ step: "asset.content", kind: "info", path: key, before: undefined, after: key, specRef: "phase 3 §5.1",
    message: `The file's content doesn't match .${ext}. It was taken as it is.` });
  return rec.changes;
}
