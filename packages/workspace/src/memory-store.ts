import type { Binaries } from "@ccedit/core";
import { binariesFrom, binaryEntries, IMAGE_KEY, type Store, type StoreFallback } from "./store.ts";
import type { CardId, CardRecord, CardSummary, OriginalRecord, StoredCard } from "./types.ts";

/** A Store in memory: for tests, and when the browser won't keep data. Values are cloned in and out, as IndexedDB does. */
export class MemoryStore implements Store {
  readonly mode = "memory" as const;
  readonly readOnly: boolean = false;
  /** Why openStore chose memory; undefined for a MemoryStore made on purpose (tests). */
  readonly fallback: StoreFallback | undefined;
  readonly #records = new Map<CardId, CardRecord>();
  readonly #originals = new Map<CardId, OriginalRecord>();
  readonly #binaries = new Map<CardId, Map<string, Uint8Array>>();

  constructor(options: { fallback?: StoreFallback } = {}) {
    this.fallback = options.fallback;
  }

  async listSummaries(): Promise<CardSummary[]> {
    return [...this.#records.values()].map((r) => structuredClone(r.summary));
  }

  async getRecord(id: CardId): Promise<CardRecord | undefined> {
    const r = this.#records.get(id);
    return r && structuredClone(r);
  }

  async getOriginal(id: CardId): Promise<OriginalRecord | undefined> {
    const o = this.#originals.get(id);
    return o && structuredClone(o);
  }

  async getBinaries(id: CardId): Promise<Binaries> {
    return binariesFrom(structuredClone([...(this.#binaries.get(id) ?? new Map<string, Uint8Array>())]));
  }

  async getImage(id: CardId): Promise<Uint8Array | undefined> {
    const image = this.#binaries.get(id)?.get(IMAGE_KEY);
    return image && structuredClone(image);
  }

  async findBySha256(sha256: string, item?: string): Promise<CardId | undefined> {
    for (const [id, o] of this.#originals) if (o.sha256 === sha256 && o.item?.id === item) return id;
    return undefined;
  }

  async putCard(card: StoredCard): Promise<void> {
    // Clone everything before changing anything: a value that can't be stored fails the whole card.
    const { record, original, binaries } = structuredClone(card);
    const id = record.id;
    this.#records.set(id, record);
    if (original) this.#originals.set(id, original);
    else this.#originals.delete(id);
    this.#binaries.set(id, new Map(binaryEntries(binaries)));
  }

  async putRecord(record: CardRecord): Promise<void> {
    this.#records.set(record.id, structuredClone(record));
  }

  async replaceCard(record: CardRecord, binaries: Binaries): Promise<void> {
    const copy = structuredClone({ record, binaries });
    this.#records.set(record.id, copy.record);
    this.#binaries.set(record.id, new Map(binaryEntries(copy.binaries)));
  }

  async putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void> {
    const copy = bytes && structuredClone(bytes);
    const map = this.#binaries.get(id) ?? new Map<string, Uint8Array>();
    if (copy) map.set(key, copy);
    else map.delete(key);
    this.#binaries.set(id, map);
  }

  async remove(ids: CardId[]): Promise<void> {
    for (const id of ids) {
      this.#records.delete(id);
      this.#originals.delete(id);
      this.#binaries.delete(id);
    }
  }

  /** Memory has no quota to report. */
  async usage(): Promise<{ used: number; quota: number } | undefined> {
    return undefined;
  }
}
