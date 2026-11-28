import { NameMap, type Binaries } from "@ccedit/core";
import type { CardId, CardRecord, CardSummary, OriginalRecord, StorageMode, StoredCard } from "./types.ts";

/** Why the workspace keeps cards in memory instead of IndexedDB (openStore's fallback). */
export type FallbackReason = "no-indexeddb" | "probe-failed" | "open-failed" | "migration-failed";

export interface StoreFallback {
  reason: FallbackReason;
  /** The browser's message, or what didn't answer in time. */
  detail: string;
}

/**
 * Where cards rest. Every method resolves with copies: changing a returned object never changes what is stored.
 * - putCard writes a whole NEW card: record, original (none for a record made in the editor) and binaries in one
 *   transaction; without an original, an original stored under that id is deleted. On an existing id it is only
 *   for replacing the whole card (restore "replace" = remove + import); it must never be used to update an existing
 *   card's record or binaries (use putRecord / replaceCard, which leave the original untouched; spec §4.2: an
 *   originals record is written once, at import, and deleted only on removal). If it fails, nothing of it is stored
 *   and an existing card under that id stays intact.
 * - putRecord writes only the card record (the autosave path).
 * - replaceCard writes the record and replaces all binaries in one transaction; the original is not touched.
 * - putBinary writes one binary of a card (IMAGE_KEY for the picture), or deletes it when `bytes` is undefined; the
 *   record, the original and the other binaries are not touched (the Assets tab's writes).
 * - remove deletes record, original and binaries of each id; unknown ids are ignored.
 */
export interface Store {
  readonly mode: StorageMode;
  /** True when the store can be read but not written (an IndexedDB database from a newer app version). */
  readonly readOnly: boolean;
  /** Set on the MemoryStore openStore falls back to: why IndexedDB isn't used. */
  readonly fallback?: StoreFallback | undefined;
  listSummaries(): Promise<CardSummary[]>;
  getRecord(id: CardId): Promise<CardRecord | undefined>;
  getOriginal(id: CardId): Promise<OriginalRecord | undefined>;
  getBinaries(id: CardId): Promise<Binaries>;
  /** Only the picture (binaries key IMAGE_KEY), or undefined; reads no asset. */
  getImage(id: CardId): Promise<Uint8Array | undefined>;
  /** The card whose original has this sha256 and, for an item of a multi-item file, this item id; without `item`,
   * only an original without an item matches (phase 7 §2.4). */
  findBySha256(sha256: string, item?: string): Promise<CardId | undefined>;
  putCard(card: StoredCard): Promise<void>;
  putRecord(record: CardRecord): Promise<void>;
  replaceCard(record: CardRecord, binaries: Binaries): Promise<void>;
  putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void>;
  remove(ids: CardId[]): Promise<void>;
  usage(): Promise<{ used: number; quota: number } | undefined>;
}

/** The binaries key of the stripped source picture; asset keys are their URIs ("embeded://…", "__asset:…"). */
export const IMAGE_KEY = "image";

/** Binaries as [key, bytes] pairs, the picture under IMAGE_KEY. */
export function binaryEntries(binaries: Binaries): [string, Uint8Array][] {
  const out: [string, Uint8Array][] = binaries.image ? [[IMAGE_KEY, binaries.image]] : [];
  return [...out, ...binaries.assets];
}

/** The inverse of binaryEntries. */
export function binariesFrom(entries: Iterable<[string, Uint8Array]>): Binaries {
  const assets = new NameMap<Uint8Array>();
  const binaries: Binaries = { assets };
  for (const [key, bytes] of entries) {
    if (key === IMAGE_KEY) binaries.image = bytes;
    else assets.set(key, bytes);
  }
  return binaries;
}
