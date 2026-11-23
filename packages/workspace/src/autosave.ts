import type { CardId, SaveState } from "./types.ts";

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const defaultTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

interface Slot {
  state: SaveState;
  dirty: boolean;
  timer?: unknown;
  writing?: Promise<void> | undefined;
}

/**
 * Writes each card at most once every `delayMs`: the first change after a write starts a timer, later changes ride
 * along, and the write takes the latest state. A failed write leaves the card dirty with state "failed"; the next
 * schedule() or flush() tries again.
 */
export class Autosave {
  readonly #slots = new Map<CardId, Slot>();
  readonly #write: (id: CardId) => Promise<void>;
  readonly #onState: (id: CardId, state: SaveState) => void;
  readonly #delayMs: number;
  readonly #timers: Timers;

  constructor(write: (id: CardId) => Promise<void>, onState: (id: CardId, state: SaveState) => void, options: { delayMs?: number; timers?: Timers } = {}) {
    this.#write = write;
    this.#onState = onState;
    this.#delayMs = options.delayMs ?? 400;
    this.#timers = options.timers ?? defaultTimers;
  }

  state(id: CardId): SaveState {
    return this.#slots.get(id)?.state ?? "saved";
  }

  #slot(id: CardId): Slot {
    let slot = this.#slots.get(id);
    if (!slot) {
      slot = { state: "saved", dirty: false };
      this.#slots.set(id, slot);
    }
    return slot;
  }

  #set(id: CardId, slot: Slot, state: SaveState): void {
    if (slot.state === state) return;
    slot.state = state;
    this.#onState(id, state);
  }

  /** The card changed: write it within delayMs. */
  schedule(id: CardId): void {
    const slot = this.#slot(id);
    slot.dirty = true;
    this.#set(id, slot, "pending");
    this.#arm(id, slot);
  }

  #arm(id: CardId, slot: Slot): void {
    if (slot.timer !== undefined || slot.writing) return;
    slot.timer = this.#timers.setTimeout(() => {
      slot.timer = undefined;
      void this.#run(id, slot);
    }, this.#delayMs);
  }

  #run(id: CardId, slot: Slot): Promise<void> {
    if (slot.writing) return slot.writing;
    if (!slot.dirty) return Promise.resolve();
    slot.dirty = false;
    const current = (): boolean => this.#slots.get(id) === slot;
    slot.writing = this.#write(id).then(
      () => {
        slot.writing = undefined;
        if (!current()) return;
        if (slot.dirty) this.#arm(id, slot);
        else this.#set(id, slot, "saved");
      },
      () => {
        slot.writing = undefined;
        slot.dirty = true;
        if (current()) this.#set(id, slot, "failed");
      },
    );
    return slot.writing;
  }

  /** Write now whatever is waiting (all cards, or the given one). Resolves when done; a failure shows in state(). */
  async flush(id?: CardId): Promise<void> {
    const ids = id === undefined ? [...this.#slots.keys()] : [id];
    await Promise.all(ids.map(async (k) => {
      const slot = this.#slots.get(k);
      if (!slot) return;
      if (slot.timer !== undefined) {
        this.#timers.clearTimeout(slot.timer);
        slot.timer = undefined;
      }
      if (slot.writing) await slot.writing;
      if (slot.timer !== undefined) {
        this.#timers.clearTimeout(slot.timer);
        slot.timer = undefined;
      }
      await this.#run(k, slot);
    }));
  }

  /** Forget a card (removed, or replaced by a write that already happened). Its state becomes "saved". */
  forget(id: CardId): void {
    const slot = this.#slots.get(id);
    if (!slot) return;
    if (slot.timer !== undefined) this.#timers.clearTimeout(slot.timer);
    this.#slots.delete(id);
    if (slot.state !== "saved") this.#onState(id, "saved");
  }
}
