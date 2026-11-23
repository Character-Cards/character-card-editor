import { applyPatch, liftFile, ReadError, type Binaries, type JsonObject, type PatchOp } from "@ccedit/core";
import { Autosave } from "./autosave.ts";
import { Emitter } from "./events.ts";
import { History, applyWithInverse, withDecisionStates, type HistoryEntry } from "./history.ts";
import { openStore } from "./open.ts";
import { originalOf, recordOf } from "./original-ops.ts";
import type { Store } from "./store.ts";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, CardSummary, OriginalRecord, SaveState, StorageMode, UpgradeSidecar } from "./types.ts";

export interface ImportResult {
  imported: CardId[];
  duplicates: { fileName: string; existing: CardId }[];
  failed: { fileName: string; reason: string }[];
}

export interface ExportResult {
  files: { name: string; bytes: Uint8Array }[];
  failed: { id: CardId; name: string; reason: string }[];
}

export type WorkspaceEvent =
  | { type: "listChanged" }
  | { type: "cardChanged"; id: CardId }
  | { type: "saveState"; id: CardId; state: SaveState }
  | { type: "storageMode"; mode: StorageMode };

export interface WorkspaceOptions {
  store?: Store;
  now?: () => string;
  uuid?: () => string;
  autosaveMs?: number;
}

/** A card open in this session: the working copy and its undo history. */
interface Working {
  record: CardRecord;
  history: History;
}

export class ReadOnlyWorkspaceError extends Error {
  constructor() {
    super("This workspace is read-only: it was saved by a newer version of the editor. Nothing can be changed here; back it up or use the newer version.");
    this.name = "ReadOnlyWorkspaceError";
  }
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The record with `upgrade` set to `sidecar`, or without one when it is undefined. */
function withUpgrade(record: CardRecord, sidecar: UpgradeSidecar | undefined): CardRecord {
  const { upgrade: _old, ...rest } = record;
  return sidecar ? { ...rest, upgrade: sidecar } : rest;
}

const bySummary = (a: CardSummary, b: CardSummary): number => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Every non-drawing operation of the editor (spec §3.2). Cards are edited in memory and written back by autosave;
 * `card()` returns the working copy, which callers must treat as immutable (each change makes a new object).
 */
export class Workspace {
  readonly #store: Store;
  readonly #now: () => string;
  readonly #uuid: () => string;
  readonly #events = new Emitter<WorkspaceEvent>();
  readonly #open = new Map<CardId, Working>();
  readonly #autosave: Autosave;
  readonly #removals = new Map<CardId, number>();

  private constructor(store: Store, options: WorkspaceOptions) {
    this.#store = store;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#uuid = options.uuid ?? (() => globalThis.crypto.randomUUID());
    this.#autosave = new Autosave((id) => this.#persist(id), (id, state) => this.#events.emit({ type: "saveState", id, state }), {
      delayMs: options.autosaveMs ?? 400,
    });
  }

  /** A workspace over `options.store`, or over openStore() (IndexedDB, else memory). */
  static async open(options: WorkspaceOptions = {}): Promise<Workspace> {
    return new Workspace(options.store ?? (await openStore()), options);
  }

  get mode(): StorageMode {
    return this.#store.mode;
  }

  /** Mirrors the store: when true, every operation that would change a card rejects with ReadOnlyWorkspaceError. */
  get readOnly(): boolean {
    return this.#store.readOnly;
  }

  #writable(): void {
    if (this.#store.readOnly) throw new ReadOnlyWorkspaceError();
  }

  on(listener: (e: WorkspaceEvent) => void): () => void {
    return this.#events.on(listener);
  }

  /** The card list: stored summaries, with the working copy's for open cards; sorted by name, then id. */
  async summaries(): Promise<CardSummary[]> {
    const stored = await this.#store.listSummaries();
    return stored.map((s) => this.#open.get(s.id)?.record.summary ?? s).sort(bySummary);
  }

  async card(id: CardId): Promise<CardRecord | undefined> {
    return (await this.#working(id))?.record;
  }

  async original(id: CardId): Promise<OriginalRecord | undefined> {
    return this.#store.getOriginal(id);
  }

  async binaries(id: CardId): Promise<Binaries> {
    return this.#store.getBinaries(id);
  }

  async usage(): Promise<{ used: number; quota: number } | undefined> {
    return this.#store.usage();
  }

  saveState(id: CardId): SaveState {
    return this.#autosave.state(id);
  }

  async #working(id: CardId): Promise<Working | undefined> {
    const open = this.#open.get(id);
    if (open) return open;
    const generation = this.#removals.get(id) ?? 0;
    const record = await this.#store.getRecord(id);
    if (!record) return undefined;
    // Removed while we waited: don't resurrect it.
    if ((this.#removals.get(id) ?? 0) !== generation) return undefined;
    // Another call may have opened it while we waited.
    const raced = this.#open.get(id);
    if (raced) return raced;
    const w: Working = { record, history: new History() };
    this.#open.set(id, w);
    return w;
  }

  async #require(id: CardId): Promise<Working> {
    const w = await this.#working(id);
    if (!w) throw new Error(`There is no card ${id} in the workspace.`);
    return w;
  }

  /** Autosave's writer: recompute the summary (validate, pending) and write the record. */
  async #persist(id: CardId): Promise<void> {
    const w = this.#open.get(id);
    if (!w) return;
    const { summary: old, ...rest } = w.record;
    w.record = { ...w.record, summary: summarize(rest, old) };
    try {
      await this.#store.putRecord(w.record);
    } finally {
      this.#events.emit({ type: "listChanged" });
    }
  }

  /** Make `card` / `sidecar` the working copy, record `entry` for undo, and schedule the autosave. */
  #change(id: CardId, w: Working, card: JsonObject, sidecar: UpgradeSidecar | undefined, entry?: HistoryEntry): void {
    const record = withUpgrade({ ...w.record, card }, sidecar);
    w.record = { ...record, summary: { ...record.summary, updatedAt: this.#now() } };
    if (entry) w.history.push(entry);
    this.#events.emit({ type: "cardChanged", id });
    this.#autosave.schedule(id);
  }

  async importFiles(files: { name: string; bytes: Uint8Array }[]): Promise<ImportResult> {
    this.#writable();
    const result: ImportResult = { imported: [], duplicates: [], failed: [] };
    for (const file of files) {
      let lifted;
      try {
        lifted = liftFile(file.bytes, file.name);
      } catch (e) {
        result.failed.push({ fileName: file.name, reason: e instanceof ReadError ? e.message : `The upgrade failed: ${message(e)}` });
        continue;
      }
      try {
        const existing = await this.#store.findBySha256(lifted.source.sha256);
        if (existing !== undefined) {
          result.duplicates.push({ fileName: file.name, existing });
          continue;
        }
        const id = this.#uuid();
        const now = this.#now();
        const { record, binaries } = recordOf(id, lifted, now);
        await this.#store.putCard({ record, original: originalOf(lifted, file.bytes, now), binaries });
        result.imported.push(id);
      } catch (e) {
        result.failed.push({ fileName: file.name, reason: `The workspace couldn't store it: ${message(e)}` });
      }
    }
    if (result.imported.length) this.#events.emit({ type: "listChanged" });
    return result;
  }

  /** Apply `ops` to the working copy as one undoable step. A bad op throws and changes nothing. */
  async edit(id: CardId, ops: PatchOp[], label: string): Promise<void> {
    this.#writable();
    const mine = structuredClone(ops);
    const w = await this.#require(id);
    const { doc, inverse } = applyWithInverse(w.record.card, mine);
    this.#change(id, w, doc, w.record.upgrade, { ops: mine, inverse, label, decisions: [] });
  }

  async undo(id: CardId): Promise<boolean> {
    this.#writable();
    const w = this.#open.get(id);
    const entry = w?.history.undo();
    if (!w || !entry) return false;
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "before");
    this.#change(id, w, applyPatch(w.record.card, entry.inverse), sidecar);
    return true;
  }

  async redo(id: CardId): Promise<boolean> {
    this.#writable();
    const w = this.#open.get(id);
    const entry = w?.history.redo();
    if (!w || !entry) return false;
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "after");
    this.#change(id, w, applyPatch(w.record.card, entry.ops), sidecar);
    return true;
  }

  canUndo(id: CardId): boolean {
    return this.#open.get(id)?.history.canUndo ?? false;
  }

  canRedo(id: CardId): boolean {
    return this.#open.get(id)?.history.canRedo ?? false;
  }

  /** Delete the workspace copies (record, original, binaries). Imported files elsewhere are not touched. */
  async remove(ids: CardId[]): Promise<void> {
    this.#writable();
    for (const id of ids) {
      this.#autosave.forget(id);
      this.#open.delete(id);
      this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
    }
    await this.#store.remove(ids);
    this.#events.emit({ type: "listChanged" });
  }

  /**
   * Forget every working copy and its undo/redo history WITHOUT writing them, so the next card() reads the store.
   * For a tab that becomes the editor after another tab edited: its stale copies must not overwrite those edits.
   * Emits listChanged, and cardChanged for each card that was open.
   */
  async reload(): Promise<void> {
    const ids = [...this.#open.keys()];
    for (const id of ids) this.#autosave.forget(id);
    this.#open.clear();
    this.#events.emit({ type: "listChanged" });
    for (const id of ids) this.#events.emit({ type: "cardChanged", id });
  }

  /** Write every pending autosave now (switching cards, page hidden, before a hand-over). */
  async flush(): Promise<void> {
    await this.#autosave.flush();
  }
}
