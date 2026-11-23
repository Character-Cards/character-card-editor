import type { Binaries } from "@ccedit/core";
import { MemoryStore } from "../src/memory-store.ts";
import type { CardRecord, StoredCard } from "../src/types.ts";

/** A MemoryStore whose writes fail while `failing` is true (quota, disk errors). */
export class FlakyStore extends MemoryStore {
  failing = false;
  /** Set to make the store (and so the workspace over it) read-only. */
  override readOnly = false;
  putRecords = 0;

  #check(): void {
    if (this.failing) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
  }

  override async putCard(card: StoredCard): Promise<void> {
    this.#check();
    return super.putCard(card);
  }

  override async putRecord(record: CardRecord): Promise<void> {
    this.putRecords++;
    this.#check();
    return super.putRecord(record);
  }

  override async replaceCard(record: CardRecord, binaries: Binaries): Promise<void> {
    this.#check();
    return super.replaceCard(record, binaries);
  }

  override async putBinary(id: string, key: string, bytes: Uint8Array | undefined): Promise<void> {
    this.#check();
    return super.putBinary(id, key, bytes);
  }
}
