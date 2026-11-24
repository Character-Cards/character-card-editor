import { strFromU8, strToU8, unzipSync, zipSync, type Zippable, type ZipOptions } from "fflate";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject } from "@ccedit/core";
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

/** The backup zip of spec §4.4. Card ids must be plain ids (they name folders). */
export function backupZip(cards: readonly StoredCard[], created: string): Uint8Array {
  const files: Zippable = {};
  const manifest: BackupManifest = { format: BACKUP_FORMAT, created, cards: cards.map((c) => c.record.id) };
  files[MANIFEST] = json(manifest);
  for (const { record, original, binaries } of cards) {
    if (!ID.test(record.id)) throw new BackupError(`The card id ${JSON.stringify(record.id)} can't name a folder.`);
    const dir = `cards/${record.id}/`;
    const { upgrade, ...plain } = record;
    if (original) {
      const { bytes, ...meta } = original;
      files[`${dir}card.json`] = json({ record: plain, original: meta } satisfies CardFile);
      // PNG and CHARX originals, pictures and assets are compressed already: store them (level 0), which keeps the
      // main thread's zipping short.
      files[`${dir}original/${originalName(original.fileName)}`] = original.container === "json" ? bytes : [bytes, STORED];
    } else {
      files[`${dir}card.json`] = json({ record: plain } satisfies CardFile);
    }
    if (upgrade) files[`${dir}sidecar.json`] = json(upgrade);
    for (const [key, data] of binaryEntries(binaries)) files[`${dir}binaries/${encodeKey(key)}`] = [data, STORED];
  }
  return zipSync(files);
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
  const kinds = new Map<string, string>();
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
  if (new Set(value.pending).size !== value.pending.length) return wrong("pending names a change twice");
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

function readCard(files: Record<string, Uint8Array>, id: string, format: number): StoredCard {
  if (!ID.test(id)) throw new Error("The card id is not a plain id.");
  const dir = `cards/${id}/`;
  const cardFile = parse(files[`${dir}card.json`], "card.json");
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
  if (record.assetFiles !== undefined && (!isStringArray(record.assetFiles) || new Set(record.assetFiles).size !== record.assetFiles.length)) {
    throw new Error("card.json has assetFiles that aren't a list of distinct file keys.");
  }
  const sidecarBytes = files[`${dir}sidecar.json`];
  const upgrade = sidecarBytes ? checkSidecar(parse(sidecarBytes, "sidecar.json")) : undefined;
  const entries: [string, Uint8Array][] = [];
  for (const [path, data] of Object.entries(files)) {
    if (!path.startsWith(`${dir}binaries/`)) continue;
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
function readOriginal(files: Record<string, Uint8Array>, dir: string, value: unknown): OriginalRecord {
  const meta = (isObject(value) ? value : {}) as unknown as Omit<OriginalRecord, "bytes">;
  if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
  if (typeof meta.form !== "string") throw new Error("card.json has no source form for the original.");
  const item = meta.item as unknown;
  if (item !== undefined && (!isObject(item) || typeof item.id !== "string" || typeof item.label !== "string")) {
    throw new Error("card.json has an original item that isn't an id and a label.");
  }
  const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
  if (!bytes) throw new Error("The original file is missing.");
  if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
  return { ...meta, bytes };
}

/** Read a backup zip. Throws BackupError when the file as a whole can't be used; a bad card fails only itself. */
export function readBackup(bytes: Uint8Array): { manifest: BackupManifest; cards: BackupCard[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new BackupError("This file is not a zip archive, so it is not a workspace backup.");
  }
  let manifest: unknown;
  try {
    manifest = parse(files[MANIFEST], MANIFEST);
  } catch {
    throw new BackupError(`This zip has no readable ${MANIFEST}, so it is not a workspace backup.`);
  }
  if (!isObject(manifest) || typeof manifest.format !== "number" || !Array.isArray(manifest.cards) || !manifest.cards.every((c) => typeof c === "string")) {
    throw new BackupError(`${MANIFEST} has the wrong shape.`);
  }
  if (manifest.format > BACKUP_FORMAT) {
    throw new BackupError(`This backup was made by a newer version of the editor (format ${manifest.format}); this one reads format ${BACKUP_FORMAT}.`);
  }
  const ids = manifest.cards as string[];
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
