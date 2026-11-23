import { strFromU8, strToU8, unzipSync, zipSync, type Zippable, type ZipOptions } from "fflate";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject } from "@ccedit/core";
import { binariesFrom, binaryEntries } from "./store.ts";
import type { CardId, CardRecord, OriginalRecord, StoredCard, UpgradeSidecar } from "./types.ts";

export const BACKUP_FORMAT = 1;
export const MANIFEST = "ccedit-backup.json";

export interface BackupManifest {
  format: number;
  created: string;
  cards: CardId[];
}

/** What cards/<id>/card.json holds: the record without its sidecar, and the original without its bytes. */
interface CardFile {
  record: Omit<CardRecord, "upgrade">;
  original: Omit<OriginalRecord, "bytes">;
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
    const { bytes, ...meta } = original;
    const cardFile: CardFile = { record: plain, original: meta };
    files[`${dir}card.json`] = json(cardFile);
    if (upgrade) files[`${dir}sidecar.json`] = json(upgrade);
    // PNG and CHARX originals, pictures and assets are compressed already: store them (level 0), which keeps the
    // main thread's zipping short.
    files[`${dir}original/${originalName(original.fileName)}`] = original.container === "json" ? bytes : [bytes, STORED];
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

function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
  if (!ID.test(id)) throw new Error("The card id is not a plain id.");
  const dir = `cards/${id}/`;
  const cardFile = parse(files[`${dir}card.json`], "card.json");
  if (!isObject(cardFile) || !isObject(cardFile.record) || !isObject(cardFile.original)) throw new Error("card.json has the wrong shape.");
  const record = cardFile.record as unknown as Omit<CardRecord, "upgrade">;
  const meta = cardFile.original as unknown as Omit<OriginalRecord, "bytes">;
  if (record.id !== id || (record.kind !== "card" && record.kind !== "lorebook") || !isObject(record.card) || !isObject(record.summary)) {
    throw new Error("card.json has the wrong shape.");
  }
  if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
  const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
  if (!bytes) throw new Error("The original file is missing.");
  if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
  const sidecarBytes = files[`${dir}sidecar.json`];
  const upgrade = sidecarBytes ? (parse(sidecarBytes, "sidecar.json") as UpgradeSidecar) : undefined;
  const entries: [string, Uint8Array][] = [];
  for (const [path, data] of Object.entries(files)) {
    if (!path.startsWith(`${dir}binaries/`)) continue;
    const key = decodeKey(path.slice(`${dir}binaries/`.length));
    if (key === undefined) throw new Error(`${path} is not a binaries file this editor writes.`);
    entries.push([key, data]);
  }
  return {
    record: { ...record, ...(upgrade ? { upgrade } : {}) },
    original: { ...meta, bytes },
    binaries: binariesFrom(entries),
  };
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
      return { ok: true, card: readCard(files, id) };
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
