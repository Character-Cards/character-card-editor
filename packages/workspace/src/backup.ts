import { strFromU8, strToU8, type ZipOptions } from "fflate";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, MAX_ZIP_ENTRIES, NameMap, NameSet, ReadError, unzipMembers } from "@ccedit/core";
import { zipEntries, type ZipEntry } from "./zip.ts";
import { binariesFrom, binaryEntries } from "./store.ts";
import { summarize } from "./summary.ts";
import { authoredForm, originOf, summaryItemOf, type CardId, type CardRecord, type OriginalRecord, type StoredCard, type UpgradeSidecar } from "./types.ts";

/** 2: records may have an origin and, when made in the editor, no original. Format 1 backups still restore. */
export const BACKUP_FORMAT = 2;
export const MANIFEST = "ccedit-backup.json";

export interface BackupManifest {
  format: number;
  created: string;
  cards: CardId[];
}

/** What cards/<id>/card.json holds: the record without its sidecar, and the original without its bytes (none for a
 * record made in the editor). */
interface CardFile {
  record: Omit<CardRecord, "upgrade">;
  original?: Omit<OriginalRecord, "bytes">;
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

/**
 * A binaries key as one file name: percent-encoding (encodeURIComponent) with "." also encoded, plus ".bin". The
 * result holds only [A-Za-z0-9-_!~*'()%] before ".bin", so no key can make a "/" a "." or ".." segment, or an empty
 * name: every key stays inside its binaries/ folder and round-trips exactly.
 */
export function encodeKey(key: string): string {
  return `${encodeURIComponent(key).replace(/\./g, "%2E")}.bin`;
}

/** The key of a name made by encodeKey, or undefined for any other name. */
export function decodeKey(name: string): string | undefined {
  if (!/^[A-Za-z0-9\-_!~*'()%]*\.bin$/.test(name)) return undefined;
  try {
    return decodeURIComponent(name.slice(0, -".bin".length));
  } catch {
    return undefined;
  }
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_FILE = /^[^/\\\u0000-\u001f]+$/;

/** The original's file name as one path segment: itself when safe, else encoded like a binaries key. */
const originalName = (fileName: string): string =>
  SAFE_FILE.test(fileName) && fileName !== "." && fileName !== ".." ? fileName : encodeKey(fileName);

/** Zip entry options for data that is compressed already. */
export const STORED: ZipOptions = { level: 0 };

const json = (value: unknown): Uint8Array => strToU8(`${JSON.stringify(value, null, 2)}\n`);

/** The most bytes a ZIP member name holds (its 16-bit length field). */
const MAX_MEMBER_NAME = 0xffff;

/** A card as a refusal names it: its list name (cut short) and its id. */
const cardLabel = (record: CardRecord): string => {
  const name = record.summary.name;
  return `The card ${JSON.stringify(name.length > 80 ? `${name.slice(0, 80)}…` : name)} (${record.id})`;
};

/** The backup zip of spec §4.4. Card ids must be plain ids (they name folders). */
export function backupZip(cards: readonly StoredCard[], created: string): Uint8Array {
  // Member paths hold asset URIs, which a file supplies and may make long: they are kept in a NameMap and zipped from
  // a list (zipEntries), never as an object's keys (phase 19). A path set twice keeps its first place, as before.
  const files = new NameMap<Uint8Array | [Uint8Array, ZipOptions]>();
  const manifest: BackupManifest = { format: BACKUP_FORMAT, created, cards: cards.map((c) => c.record.id) };
  const manifestBytes = json(manifest);
  files.set(MANIFEST, manifestBytes);
  const encoder = new TextEncoder();
  for (const { record, original, binaries } of cards) {
    if (!ID.test(record.id)) throw new BackupError(`The card id ${JSON.stringify(record.id)} can't name a folder.`);
    const dir = `cards/${record.id}/`;
    const { upgrade, ...plain } = record;
    const before = files.size;
    let cardBytes = 0;
    const add = (path: string, v: Uint8Array | [Uint8Array, ZipOptions]): void => {
      files.set(path, v);
      cardBytes += (Array.isArray(v) ? v[0] : v).length;
    };
    if (original) {
      const { bytes, ...meta } = original;
      add(`${dir}card.json`, json({ record: plain, original: meta } satisfies CardFile));
      // PNG and CHARX originals, pictures and assets are compressed already: store them (level 0), which keeps the
      // main thread's zipping short.
      const path = `${dir}original/${originalName(original.fileName)}`;
      const size = encoder.encode(path).length;
      if (size > MAX_MEMBER_NAME) {
        throw new BackupError(`${cardLabel(record)} has an original file name of ${size} bytes in the backup, more than the ${MAX_MEMBER_NAME} a ZIP member name holds; it can't be backed up.`);
      }
      add(path, original.container === "json" ? bytes : [bytes, STORED]);
    } else {
      add(`${dir}card.json`, json({ record: plain } satisfies CardFile));
    }
    if (upgrade) add(`${dir}sidecar.json`, json(upgrade));
    for (const [key, data] of binaryEntries(binaries)) {
      // encodeKey writes ASCII only, so the path's length is its size in bytes. A key that reads short can encode long:
      // "/" takes 3 bytes and a 3-byte UTF-8 character 9.
      const path = `${dir}binaries/${encodeKey(key)}`;
      if (path.length > MAX_MEMBER_NAME) {
        throw new BackupError(`${cardLabel(record)} has an asset whose name takes ${path.length} bytes in the backup, more than the ${MAX_MEMBER_NAME} a ZIP member name holds; it can't be backed up.`);
      }
      add(path, [data, STORED]);
    }
    // One card past a limit on its own (with the manifest, as a backup of it alone holds) can't be backed up in any
    // set of cards: the refusal names it, rather than saying to back up fewer cards.
    const own = files.size - before;
    if (1 + own > MAX_ZIP_ENTRIES) {
      throw new BackupError(`${cardLabel(record)} has ${own} files to back up: with the backup's own list, more than the ${MAX_ZIP_ENTRIES} a backup can be read back with, so it can't be backed up.`);
    }
    // The manifest of a backup of this card alone, which lists only its id: the whole backup's lists every card's, so
    // a card that fits alone could be refused by name (phase 19 final re-review R3). Its own size, so linear in all.
    if (json({ ...manifest, cards: [record.id] }).length + cardBytes > BACKUP_MAX_EXPANDED) {
      throw new BackupError(`${cardLabel(record)} has ${cardBytes} bytes of files to back up: with the backup's own list, more than the ${BACKUP_MAX_EXPANDED} a backup can be read back with, so it can't be backed up.`);
    }
  }
  // A reader takes at most MAX_ZIP_ENTRIES members (core's unzipMembers, as readBackup reads it): a larger backup is
  // refused here, where it is made, rather than written and found unreadable at restore.
  if (files.size > MAX_ZIP_ENTRIES) {
    throw new BackupError(`The backup would hold ${files.size} files, more than the ${MAX_ZIP_ENTRIES} a backup can be read back with; back up fewer cards at a time.`);
  }
  // readBackup refuses a backup whose files expand past BACKUP_MAX_EXPANDED in all (each member counts its own bytes,
  // as unzipMembers counts them): a larger one is refused here too, not written and found unreadable at restore.
  let expanded = 0;
  for (const [, v] of files) expanded += (Array.isArray(v) ? v[0] : v).length;
  if (expanded > BACKUP_MAX_EXPANDED) {
    throw new BackupError(`The backup would hold ${expanded} bytes of files, more than the ${BACKUP_MAX_EXPANDED} a backup can be read back with; back up fewer cards at a time.`);
  }
  return zipEntries([...files].map(([path, v]): ZipEntry => (Array.isArray(v) ? [path, v[0], v[1].level] : [path, v])));
}

export type BackupCard = { ok: true; card: StoredCard } | { ok: false; id: string; fileName: string; reason: string };

const parse = (bytes: Uint8Array | undefined, what: string): unknown => {
  if (!bytes) throw new Error(`${what} is missing.`);
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    throw new Error(`${what} is not JSON.`);
  }
};

const CHANGE_KINDS = new Set(["mechanical", "judgement", "loss", "info"]);
const ORIGINS = new Set(["imported", "new", "extracted"]);
const DECISION_KINDS = new Set(["accept", "reject", "edit"]);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/**
 * The shape the review needs from a sidecar, checked instead of trusted: a report whose changes each have an id,
 * step, kind, path and message (alternatives, when present, an array); pending ids naming judgements of that report,
 * each once; decisions keyed by change ids, each accept, reject or edit-with-a-value. Throws with what is wrong.
 */
export function checkSidecar(value: unknown): UpgradeSidecar {
  const wrong = (what: string): never => {
    throw new Error(`sidecar.json has the wrong shape: ${what}.`);
  };
  if (!isObject(value) || !isObject(value.report) || !Array.isArray(value.report.changes)) return wrong("no report with a list of changes");
  // Change ids come from the file: a NameMap and a NameSet, where a long one costs its length (phase 19).
  const kinds = new NameMap<string>();
  for (const c of value.report.changes) {
    if (!isObject(c) || typeof c.id !== "string" || typeof c.step !== "string" || typeof c.path !== "string" || typeof c.message !== "string") {
      return wrong("a change without its id, step, path or message");
    }
    if (typeof c.kind !== "string" || !CHANGE_KINDS.has(c.kind)) return wrong(`change ${c.id} has no known kind`);
    if (c.alternatives !== undefined && !Array.isArray(c.alternatives)) return wrong(`change ${c.id} has alternatives that aren't a list`);
    if (kinds.has(c.id)) return wrong(`change ${c.id} appears twice`);
    kinds.set(c.id, c.kind);
  }
  if (!isStringArray(value.pending)) return wrong("pending is not a list of change ids");
  if (new NameSet(value.pending).size !== value.pending.length) return wrong("pending names a change twice");
  for (const id of value.pending) if (kinds.get(id) !== "judgement") return wrong(`pending ${id} is not a judgement of the report`);
  if (!isObject(value.decisions)) return wrong("decisions is not an object");
  for (const [id, d] of Object.entries(value.decisions)) {
    if (!kinds.has(id)) return wrong(`decision ${id} names no change of the report`);
    if (!isObject(d) || typeof d.kind !== "string" || !DECISION_KINDS.has(d.kind) || (d.kind === "edit" && !Object.hasOwn(d, "value"))) {
      return wrong(`decision ${id} is not accept, reject or edit with a value`);
    }
  }
  return value as unknown as UpgradeSidecar;
}

/** A backup's files by path, and each card folder's binaries files, grouped in one pass (so no card looks at every
 * file of the archive). Only a folder named by a plain id is grouped: no other is ever read. */
interface BackupFiles {
  get(path: string): Uint8Array | undefined;
  binaries(dir: string): readonly [string, Uint8Array][];
}

const BINARIES_PATH = /^(cards\/[A-Za-z0-9_-]{1,128}\/)binaries\//;

function backupFiles(members: ReadonlyMap<string, Uint8Array>): BackupFiles {
  const byDir = new Map<string, [string, Uint8Array][]>();
  for (const [path, data] of members) {
    const dir = BINARIES_PATH.exec(path)?.[1];
    if (dir === undefined) continue;
    let list = byDir.get(dir);
    if (list === undefined) byDir.set(dir, (list = []));
    list.push([path, data]);
  }
  return { get: (path) => members.get(path), binaries: (dir) => byDir.get(dir) ?? [] };
}

function readCard(files: BackupFiles, id: string, format: number): StoredCard {
  if (!ID.test(id)) throw new Error("The card id is not a plain id.");
  const dir = `cards/${id}/`;
  const cardFile = parse(files.get(`${dir}card.json`), "card.json");
  if (!isObject(cardFile) || !isObject(cardFile.record) || (cardFile.original !== undefined && !isObject(cardFile.original))) throw new Error("card.json has the wrong shape.");
  const stored = cardFile.record as unknown as Omit<CardRecord, "upgrade">;
  // Format 1 records have no origin: any `origin` in one is ignored and the record reads as imported.
  let record: Omit<CardRecord, "upgrade"> = stored;
  if (format < 2) {
    const { origin: _ignored, ...withoutOrigin } = stored;
    record = withoutOrigin;
  }
  if (record.id !== id || (record.kind !== "card" && record.kind !== "lorebook") || !isObject(record.card) || !isObject(record.summary)) {
    throw new Error("card.json has the wrong shape.");
  }
  // Only an imported record has (and needs) an original.
  if (record.origin !== undefined && !ORIGINS.has(record.origin)) throw new Error(`card.json has an unknown origin ${JSON.stringify(record.origin)}.`);
  const ex = record.extractedFrom as unknown;
  if (ex !== undefined && (!isObject(ex) || typeof ex.id !== "string" || typeof ex.name !== "string")) throw new Error("card.json has an extractedFrom that isn't an id and a name.");
  if (ex !== undefined && originOf(record) !== "extracted") throw new Error("card.json has an extractedFrom, but the card wasn't extracted.");
  const imported = originOf(record) === "imported";
  if (!imported && cardFile.original !== undefined) throw new Error("card.json has an original, but the card was made in the editor.");
  const original = imported ? readOriginal(files, dir, cardFile.original) : undefined;
  // The Assets tab's file keys (kept: backups keep removed asset files, so undo and a later export still know them).
  if (record.assetFiles !== undefined && (!isStringArray(record.assetFiles) || new NameSet(record.assetFiles).size !== record.assetFiles.length)) {
    throw new Error("card.json has assetFiles that aren't a list of distinct file keys.");
  }
  const sidecarBytes = files.get(`${dir}sidecar.json`);
  const upgrade = sidecarBytes ? checkSidecar(parse(sidecarBytes, "sidecar.json")) : undefined;
  const entries: [string, Uint8Array][] = [];
  for (const [path, data] of files.binaries(dir)) {
    const key = decodeKey(path.slice(`${dir}binaries/`.length));
    if (key === undefined) throw new Error(`${path} is not a binaries file this editor writes.`);
    entries.push([key, data]);
  }
  const binaries = binariesFrom(entries);
  // The list row is recomputed from what was read (name, errors, pending, picture), never taken from the backup.
  const { summary: old, ...rest } = record;
  const plain = { ...rest, ...(upgrade ? { upgrade } : {}) };
  const updatedAt = typeof old.updatedAt === "string" ? old.updatedAt : typeof original?.importedAt === "string" ? original.importedAt : "";
  const rev = old.imageRev;
  const item = summaryItemOf(original);
  const summary = summarize(plain, {
    ...(item ? { item } : {}),
    form: original ? original.form : authoredForm(record.kind),
    hasImage: binaries.image !== undefined,
    updatedAt,
    ...(typeof rev === "number" && Number.isSafeInteger(rev) && rev >= 0 ? { imageRev: rev } : {}),
  });
  return { record: { ...plain, summary }, ...(original ? { original } : {}), binaries };
}

/** An imported record's original from card.json's metadata and the original/ file, checked against its fingerprint. */
function readOriginal(files: BackupFiles, dir: string, value: unknown): OriginalRecord {
  const meta = (isObject(value) ? value : {}) as unknown as Omit<OriginalRecord, "bytes">;
  if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
  if (typeof meta.form !== "string") throw new Error("card.json has no source form for the original.");
  const item = meta.item as unknown;
  if (item !== undefined && (!isObject(item) || typeof item.id !== "string" || typeof item.label !== "string")) {
    throw new Error("card.json has an original item that isn't an id and a label.");
  }
  const bytes = files.get(`${dir}original/${originalName(meta.fileName)}`);
  if (!bytes) throw new Error("The original file is missing.");
  if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
  return { ...meta, bytes };
}

/** The most bytes a backup's files may expand to: a backup holds every card's original and binaries (one asset file may
 * be 512 MiB, asset-files.ts), so it gets more room than a card archive's 512 MiB. */
export const BACKUP_MAX_EXPANDED = 2 * 1024 * 1024 * 1024;

/** Read a backup zip. Throws BackupError when the file as a whole can't be used; a bad card fails only itself. The
 * archive is read with the core's zip reader and its limits (at most 100,000 entries; the declared sizes, checked
 * before anything is inflated, at most `maxExpanded` bytes in all; a member that inflates past its declared size is
 * damage), as every other archive is. A path given twice keeps the last bytes, as before. */
export function readBackup(bytes: Uint8Array, maxExpanded: number = BACKUP_MAX_EXPANDED): { manifest: BackupManifest; cards: BackupCard[] } {
  let files: BackupFiles;
  try {
    files = backupFiles(unzipMembers(bytes, maxExpanded, undefined, () => {}));
  } catch (e) {
    if (e instanceof ReadError && e.code === "too-large") {
      throw new BackupError(`This backup would expand past its limit (${e.message}), so it was not read.`);
    }
    if (e instanceof ReadError && e.code === "bad-zip" && /^bad ZIP: more than \d+ entries$/.test(e.message)) {
      throw new BackupError(`This backup has too many files (${e.message}), so it was not read.`);
    }
    if (e instanceof ReadError) throw new BackupError("This file is not a zip archive, so it is not a workspace backup.");
    throw e;
  }
  let manifest: unknown;
  try {
    manifest = parse(files.get(MANIFEST), MANIFEST);
  } catch {
    throw new BackupError(`This zip has no readable ${MANIFEST}, so it is not a workspace backup.`);
  }
  if (!isObject(manifest) || typeof manifest.format !== "number" || !Array.isArray(manifest.cards) || !manifest.cards.every((c) => typeof c === "string")) {
    throw new BackupError(`${MANIFEST} has the wrong shape.`);
  }
  if (manifest.format > BACKUP_FORMAT) {
    throw new BackupError(`This backup was made by a newer version of the editor (format ${manifest.format}); this one reads format ${BACKUP_FORMAT}.`);
  }
  // Each distinct id is read once and a later repeat is ignored (permissive reading of ccedit's own format): restore
  // can hold one card for an id, and reading a listed card again for each repeat made restore cost the listings times
  // the card's size. Only plain ids (at most 128 characters) are kept in the set; any other fails on its own.
  const seen = new Set<string>();
  const ids = (manifest.cards as string[]).filter((id) => {
    if (!ID.test(id)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const cards = ids.map((id): BackupCard => {
    try {
      return { ok: true, card: readCard(files, id, manifest.format as number) };
    } catch (e) {
      return { ok: false, id, fileName: `cards/${id}`, reason: e instanceof Error ? e.message : String(e) };
    }
  });
  return { manifest: { format: manifest.format, created: typeof manifest.created === "string" ? manifest.created : "", cards: ids }, cards };
}

/** The card under another id (restore's "keep both"). */
export function withId(card: StoredCard, id: CardId): StoredCard {
  return { ...card, record: { ...card.record, id, summary: { ...card.record.summary, id } } };
}
