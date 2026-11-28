import { applyPatch, blankCard, blankLorebook, decisionKey, DecisionsFileError, diff, editOps, isObject, isPng, liftFileItems, NameMap, NameSet, parseDecisionsFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type ItemRef, type Json, type JsonObject, type LiftedItem, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
import { ASSET_FILE_LIMIT, assetKey, assetsOf, contentMismatch, referenced, releasedLosses, sameBytes, splitName, withAssetFiles, withoutReleased } from "./asset-files.ts";
import { Autosave } from "./autosave.ts";
import { backupZip, readBackup, withId } from "./backup.ts";
import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
import { Emitter } from "./events.ts";
import { exportCards, previewChanges, type ExportItem } from "./export.ts";
import { History, HISTORY_BYTES, HISTORY_CAP, applyWithInverse, withDecisionStates, type DecisionStep, type HistoryEntry } from "./history.ts";
import { openStore } from "./open.ts";
import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
import { decisionSteps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
import { IMAGE_KEY, type Store, type StoreFallback } from "./store.ts";
import { summarize } from "./summary.ts";
import { authoredForm, originOf, type CardId, type Origin, type CardRecord, type CardSummary, type Decision, type OriginalRecord, type SaveState, type StorageMode, type StoredCard, type UpgradeSidecar } from "./types.ts";

export interface ImportResult {
  imported: CardId[];
  /** `item`: which item of a multi-item file is already here (absent for a single-item file). */
  duplicates: { fileName: string; existing: CardId; item?: ItemRef }[];
  /** `plainPicture`: a picture with no card at all (ReadError.plainPicture); a folder import counts it as skipped. */
  failed: { fileName: string; reason: string; plainPicture?: true }[];
}

export interface ExportResult {
  files: { name: string; bytes: Uint8Array }[];
  failed: { id: CardId; name: string; reason: string }[];
}

export type WorkspaceEvent =
  | { type: "listChanged" }
  | { type: "cardChanged"; id: CardId }
  | { type: "saveState"; id: CardId; state: SaveState }
  | { type: "storageMode"; mode: StorageMode }
  /** Something the person asked for was skipped on purpose (an undo that would have undone another undo's step). */
  | { type: "notice"; id: CardId; message: string };

export interface WorkspaceOptions {
  store?: Store;
  now?: () => string;
  uuid?: () => string;
  autosaveMs?: number;
  /** The undo history budget of the whole workspace; default HISTORY_BYTES (tests pass a small one). */
  historyBytes?: number;
}

/** What applyDecisionsFile did: `total` decisions in the file, `applied` of them landed on at least one card,
 * `cards` cards changed, `unmatched` = total - applied. */
export interface DecisionsApplied {
  applied: number;
  total: number;
  cards: number;
  unmatched: number;
  /** Cards whose apply threw (storage failed, removed meanwhile, ...): left as they were. */
  failed: CardId[];
}

/** A card open in this session: the working copy and its undo history. */
interface Working {
  record: CardRecord;
  history: History;
  /** Binary keys chosen this session (taken before their file is written). */
  reserved: NameSet;
}

/**
 * This tab may no longer write: its editing lock went to another tab (the write check says no and writes are not
 * paused for a check). Restore and reset stop with it instead of overwriting the other tab's edits.
 */
export class NotEditorError extends Error {
  constructor(detail = "") {
    super(`This tab is no longer the editor: another tab took over editing.${detail ? ` ${detail}` : ""}`);
    this.name = "NotEditorError";
  }
}

/** The longest restore / reset wait for the editing lock's check to end. */
export const LOCK_WAIT_MS = 30_000;

export class WorkspaceError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "WorkspaceError";
  }
}

/** The editing lock's check didn't end within LOCK_WAIT_MS. */
export class LockWaitError extends WorkspaceError {
  constructor() {
    super("The editing lock didn't answer; try again.");
    this.name = "LockWaitError";
  }
}

/** The card was made in the editor (origin "new" or "extracted"): it has no original to show, download, reset to or
 * re-upgrade from. */
export class NoOriginalError extends WorkspaceError {
  constructor() {
    super("This card was made in the editor, so it has no original file.");
    this.name = "NoOriginalError";
  }
}

/** extractLorebook found nothing to extract: the card has no lorebook ("no-book"), or its lorebook has no entries. */
export class ExtractError extends WorkspaceError {
  readonly reason: "no-book" | "no-entries";
  constructor(reason: "no-book" | "no-entries") {
    super(reason === "no-book" ? "This card has no lorebook to extract." : "This card's lorebook has no entries to extract.");
    this.name = "ExtractError";
    this.reason = reason;
  }
}

/** A commit made before the workspace was reloaded from storage (edit's `since` is older than `reloads`): it was
 * built from a copy that is gone, so it is refused instead of applied to the reloaded card. */
export class CardReloadedError extends Error {
  constructor() {
    super("This card was reloaded; your last change wasn't applied.");
    this.name = "CardReloadedError";
  }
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
  /** Undo histories of cards whose working copy was evicted (evictIdle), back in use when the card is read again.
   * The History object also identifies the evicted copy: a change still running on it may take it back (#change). */
  readonly #parked = new Map<CardId, History>();
  /** Each card's asset operations (and reset) go one after another through its queue. */
  readonly #queues = new Map<CardId, Promise<void>>();
  /** Operations running or queued per card; a card with any is not idle (evictIdle). */
  readonly #busy = new Map<CardId, number>();
  /** restore / reset waiting for resumeWrites() (the lock's check after a stall). */
  #resumed: (() => void)[] = [];
  /** The card list, read from the store once at open (and on reload), then kept current by every change here. */
  #summaries = new Map<CardId, CardSummary>();
  /** The undo budget of all histories together (HISTORY_BYTES unless the options say otherwise). */
  readonly #historyBytes: number;
  /** When each history last changed (a tick of #tick), so the least recently used one is trimmed first. */
  readonly #used = new WeakMap<History, number>();
  #tick = 0;
  /** How many times reload() ran: an edit passing an older `since` was made before the reload and is refused. */
  #reloads = 0;
  /** Steps that undos called and not yet run will undo, per card: each undo takes the newest step not claimed. */
  readonly #claimed = new Map<CardId, Set<HistoryEntry>>();
  /** Cards whose stored copy reset or restore "replace" is writing: no change may land on the old working copy. */
  readonly #replacing = new Set<CardId>();

  private constructor(store: Store, options: WorkspaceOptions) {
    this.#store = store;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#uuid = options.uuid ?? (() => globalThis.crypto.randomUUID());
    this.#historyBytes = options.historyBytes ?? HISTORY_BYTES;
    this.#autosave = new Autosave((id) => this.#persist(id), (id, state) => this.#events.emit({ type: "saveState", id, state }), {
      delayMs: options.autosaveMs ?? 400,
    });
  }

  /** A workspace over `options.store`, or over openStore() (IndexedDB, else memory). */
  static async open(options: WorkspaceOptions = {}): Promise<Workspace> {
    const workspace = new Workspace(options.store ?? (await openStore()), options);
    await workspace.#loadSummaries();
    return workspace;
  }

  async #loadSummaries(): Promise<void> {
    const list = await this.#store.listSummaries();
    this.#summaries = new Map(list.map((s) => [s.id, s]));
  }

  get mode(): StorageMode {
    return this.#store.mode;
  }

  /** Why cards are kept in memory (the store openStore fell back to), or undefined. */
  get fallback(): StoreFallback | undefined {
    return this.#store.fallback;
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

  /** The card list (kept in memory, not re-read), with the working copy's summary for open cards; sorted by name, then id. */
  async summaries(): Promise<CardSummary[]> {
    return [...this.#summaries.values()].map((s) => this.#open.get(s.id)?.record.summary ?? s).sort(bySummary);
  }

  async card(id: CardId): Promise<CardRecord | undefined> {
    return (await this.#working(id))?.record;
  }

  /** The imported file; undefined when it is missing. Throws NoOriginalError for a card made in the editor. */
  async original(id: CardId): Promise<OriginalRecord | undefined> {
    this.#requireOriginal(id);
    return this.#store.getOriginal(id);
  }

  /** Throws NoOriginalError when card `id` was made in the editor (its open record or list row says so). */
  #requireOriginal(id: CardId): void {
    const origin = this.#originOfId(id);
    if (origin !== undefined && origin !== "imported") throw new NoOriginalError();
  }

  /** The origin of card `id` from its open record or list row; undefined for an id the workspace doesn't list. */
  #originOfId(id: CardId): Origin | undefined {
    const known = this.#open.get(id)?.record ?? this.#summaries.get(id);
    return known && originOf(known);
  }

  async binaries(id: CardId): Promise<Binaries> {
    return this.#store.getBinaries(id);
  }

  /** The card's picture only (thumbnails): no asset is read. */
  async image(id: CardId): Promise<Uint8Array | undefined> {
    return this.#store.getImage(id);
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
    const w: Working = { record, history: this.#parked.get(id) ?? this.#newHistory(), reserved: new NameSet() };
    this.#parked.delete(id);
    this.#open.set(id, w);
    return w;
  }

  #newHistory(): History {
    return new History(HISTORY_CAP, this.#historyBytes);
  }

  /** Every undo history held: open cards' and parked ones. */
  #histories(): Set<History> {
    return new Set([...[...this.#open.values()].map((w) => w.history), ...this.#parked.values()]);
  }

  /** The estimated size of every undo history together (entryBytes), parked ones included (tests and diagnostics). */
  get historyBytes(): number {
    let total = 0;
    for (const h of this.#histories()) total += h.bytes;
    return total;
  }

  /**
   * `current` just changed: mark it most recently used, then, while the histories together are over the budget,
   * drop the oldest steps of the least recently used ones first; `current`'s newest step always stays.
   */
  #trimHistories(current: History): void {
    this.#used.set(current, ++this.#tick);
    let total = this.historyBytes;
    if (total <= this.#historyBytes) return;
    const others = [...this.#histories()].filter((h) => h !== current).sort((a, b) => (this.#used.get(a) ?? 0) - (this.#used.get(b) ?? 0));
    for (const h of others) {
      while (total > this.#historyBytes) {
        const freed = h.dropOldest();
        if (freed === 0) break;
        total -= freed;
      }
      if (total <= this.#historyBytes) return;
    }
    while (total > this.#historyBytes) {
      const freed = current.dropOldest(true);
      if (freed === 0) return;
      total -= freed;
    }
  }

  /** How many times reload() has run; pass it as edit's `since` when an edit is queued, so a reload before it runs
   * refuses it (CardReloadedError). */
  get reloads(): number {
    return this.#reloads;
  }

  async #require(id: CardId): Promise<Working> {
    const w = await this.#working(id);
    if (!w) throw new Error(`There is no card ${id} in the workspace.`);
    return w;
  }

  /** The image revision for a card whose binaries are about to be replaced: one more than it has now. */
  #nextImageRev(id: CardId): number {
    const current = this.#open.get(id)?.record.summary ?? this.#summaries.get(id);
    const rev = current?.imageRev;
    return (typeof rev === "number" && Number.isSafeInteger(rev) && rev >= 0 ? rev : 0) + 1;
  }

  /** Autosave's writer: recompute the summary (validate, pending) and write the record. */
  async #persist(id: CardId): Promise<void> {
    const w = this.#open.get(id);
    if (!w) return;
    const { summary: old, ...rest } = w.record;
    w.record = { ...w.record, summary: summarize(rest, old) };
    this.#summaries.set(id, w.record.summary);
    try {
      await this.#store.putRecord(w.record);
    } finally {
      this.#events.emit({ type: "listChanged" });
    }
  }

  /** Make `card` / `sidecar` the working copy, record `entry` for undo, and schedule the autosave. */
  #change(id: CardId, w: Working, card: JsonObject, sidecar: UpgradeSidecar | undefined, entry?: HistoryEntry): void {
    if (this.#replacing.has(id)) throw new WorkspaceError("This card is being reset or restored; your change wasn't applied. Try again.");
    const current = this.#open.get(id);
    if (current === undefined) {
      // Evicted while this change was being made: `w` is still what is stored (only saved copies are evicted),
      // so it becomes the working copy again, with its history.
      if (this.#parked.get(id) !== w.history) throw new Error(`The card ${id} was removed or replaced meanwhile; nothing was changed.`);
      this.#parked.delete(id);
      this.#open.set(id, w);
    } else if (current !== w) {
      throw new Error(`The card ${id} was re-read meanwhile; nothing was changed. Try again.`);
    }
    const record = withUpgrade({ ...w.record, card }, sidecar);
    w.record = { ...record, summary: { ...record.summary, updatedAt: this.#now() } };
    this.#summaries.set(id, w.record.summary);
    if (entry) {
      w.history.push(entry);
      this.#trimHistories(w.history);
    }
    this.#events.emit({ type: "cardChanged", id });
    this.#autosave.schedule(id);
  }

  async importFiles(files: { name: string; bytes: Uint8Array }[]): Promise<ImportResult> {
    this.#writable();
    const result: ImportResult = { imported: [], duplicates: [], failed: [] };
    for (const file of files) {
      // Phase 7 §2.4: each item of the file (one for most files) is its own record; its original is the whole file.
      let items: LiftedItem[];
      try {
        items = liftFileItems(file.bytes, file.name);
      } catch (e) {
        result.failed.push({ fileName: file.name, reason: e instanceof ReadError ? e.message : `The upgrade failed: ${message(e)}`,
          ...(e instanceof ReadError && e.plainPicture ? { plainPicture: true as const } : {}) });
        continue;
      }
      for (const lifted of items) {
        const item = lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {};
        try {
          // A duplicate is the same file (sha256) and the same item of it.
          const existing = await this.#store.findBySha256(lifted.source.sha256, lifted.item?.id);
          if (existing !== undefined) {
            result.duplicates.push({ fileName: file.name, existing, ...item });
            continue;
          }
          const id = this.#uuid();
          const now = this.#now();
          const { record, binaries } = recordOf(id, lifted, now);
          await this.#store.putCard({ record, original: originalOf(lifted, file.bytes, now), binaries });
          this.#summaries.set(id, record.summary);
          result.imported.push(id);
        } catch (e) {
          result.failed.push({ fileName: file.name, reason: `The workspace couldn't store ${lifted.item ? `${lifted.item.label} from it` : "it"}: ${message(e)}` });
        }
      }
    }
    if (result.imported.length) this.#events.emit({ type: "listChanged" });
    return result;
  }

  /**
   * Store a blank card or lorebook (core blankCard / blankLorebook) as a new record: origin "new", no original, no
   * binaries, no upgrade review. Refused read-only, and (like restore) when this tab may no longer write.
   */
  async createBlank(kind: "card" | "lorebook"): Promise<CardId> {
    this.#writable();
    await this.#mayWrite("Nothing was created.");
    const now = this.#now();
    const card = kind === "card" ? blankCard(new Date(now)) : blankLorebook(new Date(now));
    return this.#addAuthored({ id: this.#uuid(), kind, card, origin: "new" }, now);
  }

  /**
   * Copy card `id`'s lorebook (data.character_book) into a new V4 lorebook, origin "extracted": entries, entry ids,
   * decorators, book-level localizations and every extension unchanged; the name is the book's, or "<card name>
   * lorebook" when it has none. The card itself is not changed (no edit, no undo step). Runs after the card's queued
   * operations, so the copy is the card as they leave it. Throws ExtractError when there is no book or no entry.
   */
  async extractLorebook(id: CardId): Promise<CardId> {
    this.#writable();
    return this.#exclusive(id, async (w) => {
      const source = w.record.card;
      const data = isObject(source.data) ? source.data : {};
      const book = w.record.kind === "card" ? data.character_book : undefined;
      if (!isObject(book)) throw new ExtractError("no-book");
      if (!Array.isArray(book.entries) || book.entries.length === 0) throw new ExtractError("no-entries");
      const cardName = typeof data.name === "string" ? data.name : "";
      const named = typeof book.name === "string" && book.name !== "";
      const copy = structuredClone(book);
      if (!named) copy.name = cardName ? `${cardName} lorebook` : "Lorebook";
      await this.#mayWrite("Nothing was extracted.");
      const card: JsonObject = { spec: "lorebook_v4", spec_version: "4.0", data: copy };
      return this.#addAuthored({ id: this.#uuid(), kind: "lorebook", card, origin: "extracted", extractedFrom: { id, name: cardName } }, this.#now());
    });
  }

  /** Store a record made in the editor (no original, no binaries) under its new id, and list it. */
  async #addAuthored(base: Omit<CardRecord, "summary">, updatedAt: string): Promise<CardId> {
    const record: CardRecord = { ...base, summary: summarize(base, { form: authoredForm(base.kind), hasImage: false, updatedAt }) };
    await this.#store.putCard({ record, binaries: { assets: new NameMap<Uint8Array>() } });
    this.#summaries.set(record.id, record.summary);
    this.#events.emit({ type: "listChanged" });
    return record.id;
  }

  /**
   * Apply `ops` to the working copy as one undoable step. A bad op throws and changes nothing. `since`: the value of
   * `reloads` when the edit was queued; if reload() ran since, the edit throws CardReloadedError and changes nothing.
   */
  async edit(id: CardId, ops: PatchOp[], label: string, options: { since?: number } = {}): Promise<void> {
    this.#writable();
    const stale = (): boolean => options.since !== undefined && options.since !== this.#reloads;
    if (stale()) throw new CardReloadedError();
    const mine = structuredClone(ops);
    const w = await this.#require(id);
    if (stale()) throw new CardReloadedError();
    const { doc, inverse } = applyWithInverse(w.record.card, mine);
    this.#change(id, w, doc, w.record.upgrade, { ops: mine, inverse, label, decisions: [] });
  }

  /**
   * Undo the step that is newest now. It runs after the card's queued operations (an in-flight picture replace or
   * asset add), and still undoes the step that was newest when it was called, beneath any step those operations add
   * (§3.1.4). Two undos called together undo the two newest steps. When both that step and a newer one replace the
   * picture, they can't be reordered and the newest step is undone instead.
   */
  async undo(id: CardId): Promise<boolean> {
    this.#writable();
    const history = this.#open.get(id)?.history ?? this.#parked.get(id);
    if (!history) return false;
    this.#used.set(history, ++this.#tick);
    const claimed = this.#claimed.get(id) ?? new Set<HistoryEntry>();
    const target = history.newestUnclaimed(claimed);
    // With nothing to undo and no operation queued there is nothing to wait for. With one queued it still goes
    // through the queue (a removal or reload meanwhile refuses it as before).
    if (!target && (this.#busy.get(id) ?? 0) === 0) return false;
    if (target) {
      claimed.add(target);
      this.#claimed.set(id, claimed);
    }
    try {
      return await this.#exclusive(id, (w) => this.#undoNow(id, w, target));
    } finally {
      if (target) claimed.delete(target);
      if (claimed.size === 0 && this.#claimed.get(id) === claimed) this.#claimed.delete(id);
    }
  }

  async #undoNow(id: CardId, w: Working, target: HistoryEntry | undefined): Promise<boolean> {
    if (!target) return false;
    const above = w.history.above(target);
    // Gone meanwhile (dropped from the budget, or the history was cleared): nothing left to undo.
    if (!above) return false;
    if (above.length > 0 && !(target.image && above.some((e) => e.image))) return this.#undoBeneath(id, w, target, above);
    // Both this step and a newer one replace the picture, so they can't be reordered and the newest would be undone.
    // If another pending undo claimed that one, it is theirs: do nothing and say so.
    const newest = w.history.last;
    if (newest !== undefined && newest !== target && this.#claimed.get(id)?.has(newest)) {
      this.#events.emit({ type: "notice", id, message: "Undo skipped: the newest change is being undone by another undo." });
      return false;
    }
    const entry = w.history.undo();
    if (!entry) return false;
    if (entry.image) {
      // The picture goes back first; if that write fails, the step stays undoable and the card is unchanged.
      try {
        this.#writesOpen();
        await this.#store.putBinary(id, IMAGE_KEY, entry.image.before);
      } catch (e) {
        w.history.redo();
        throw e;
      }
    }
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "before");
    this.#change(id, w, applyPatch(w.record.card, entry.inverse), sidecar);
    this.#used.set(w.history, ++this.#tick);
    if (entry.image) this.#pictureChanged(id, w, entry.image.before !== undefined);
    return true;
  }

  /** Undo `target` beneath the newer steps `above`: they are taken back, `target` is undone, and they are applied
   * again (their inverses recomputed). If they no longer apply, or anything changed while the picture was written,
   * nothing changes and it throws. */
  async #undoBeneath(id: CardId, w: Working, target: HistoryEntry, above: HistoryEntry[]): Promise<boolean> {
    const startRecord = w.record;
    const generation = this.#removals.get(id) ?? 0;
    let card: JsonObject;
    let inverses: PatchOp[][];
    let undoneInverse: PatchOp[];
    try {
      let doc = w.record.card;
      for (const e of [...above].reverse()) doc = applyPatch(doc, e.inverse);
      doc = applyPatch(doc, target.inverse);
      inverses = above.map((e) => {
        const r = applyWithInverse(doc, e.ops);
        doc = r.doc;
        return r.inverse;
      });
      // Redo must still apply on top of them.
      undoneInverse = applyWithInverse(doc, target.ops).inverse;
      card = doc;
    } catch {
      throw new WorkspaceError(`"${target.label}" can't be undone under the changes made after it; nothing was undone.`);
    }
    if (target.image) {
      this.#writesOpen();
      await this.#store.putBinary(id, IMAGE_KEY, target.image.before);
      // Edits and decisions don't wait in the queue: re-check what the rebase was built from.
      const now = w.history.above(target);
      const same = w.record === startRecord && now !== undefined && now.length === above.length && now.every((e, i) => e === above[i]) && !this.#replacing.has(id) && this.#open.get(id) === w && (this.#removals.get(id) ?? 0) === generation;
      if (!same) {
        try {
          await this.#store.putBinary(id, IMAGE_KEY, target.image.after);
        } catch (e) {
          throw new WorkspaceError(`"${target.label}" can't be undone: the card changed meanwhile, and the picture may be the earlier one now; nothing else was undone.`, { cause: e });
        }
        throw new WorkspaceError(`"${target.label}" can't be undone: the card changed meanwhile; nothing was undone.`);
      }
    }
    // No await from here: history first (it can't fail now), then the card.
    w.history.undoBeneath(target, inverses, undoneInverse);
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, target.decisions, "before");
    this.#change(id, w, card, sidecar);
    this.#trimHistories(w.history);
    if (target.image) this.#pictureChanged(id, w, target.image.before !== undefined);
    return true;
  }

  async redo(id: CardId): Promise<boolean> {
    this.#writable();
    if (!this.#open.has(id) && !this.#parked.has(id)) return false;
    return this.#exclusive(id, (w) => this.#redoNow(id, w));
  }

  async #redoNow(id: CardId, w: Working): Promise<boolean> {
    const entry = w.history.redo();
    if (!entry) return false;
    if (entry.image) {
      try {
        this.#writesOpen();
        await this.#store.putBinary(id, IMAGE_KEY, entry.image.after);
      } catch (e) {
        w.history.undo();
        throw e;
      }
    }
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "after");
    this.#change(id, w, applyPatch(w.record.card, entry.ops), sidecar);
    this.#used.set(w.history, ++this.#tick);
    if (entry.image) this.#pictureChanged(id, w, entry.image.after !== undefined);
    return true;
  }

  /** The picture was written: thumbnails reload it (imageRev) and the list knows whether there is one. */
  #pictureChanged(id: CardId, w: Working, hasImage: boolean): void {
    const imageRev = this.#nextImageRev(id);
    w.record = { ...w.record, summary: { ...w.record.summary, hasImage, imageRev } };
    this.#summaries.set(id, w.record.summary);
    this.#events.emit({ type: "listChanged" });
  }

  /** The working copy of a card (not a lorebook) and its asset `index` (an absent list reads as V4 §7.1's default
   * icon); throws when either is missing. */
  async #asset(id: CardId, index: number): Promise<{ w: Working; asset: JsonObject }> {
    const w = await this.#require(id);
    if (w.record.kind !== "card") throw new Error("A lorebook has no assets.");
    const asset = assetsOf(w.record.card)[index];
    if (!asset) throw new Error(`The card has no asset ${index + 1}.`);
    return { w, asset };
  }

  #fits(name: string, bytes: Uint8Array): void {
    if (bytes.length > ASSET_FILE_LIMIT) throw new Error(`${name} is larger than 512 MiB, so it wasn't added. The card is unchanged.`);
  }

  /** Throws when the two-tab lock (or pauseWrites) holds writes back: binary writes follow the same rule as autosave. */
  #writesOpen(): void {
    if (this.#autosave.held()) throw new WorkspaceError("Writes are paused while another tab may be editing.");
  }

  /** Run `fn` after the card's earlier asset operations: they go one at a time, so two never choose the same key. */
  async #exclusive<T>(id: CardId, fn: (w: Working) => Promise<T>): Promise<T> {
    return this.#queued(id, async () => fn(await this.#require(id)));
  }

  /** Run `fn` through the card's queue without needing the card to exist (restore and remove take the turn too). */
  #queued<T>(id: CardId, fn: () => Promise<T>): Promise<T> {
    // The queue belongs to the card, not to one Working: a reset replaces the Working, and an operation queued
    // behind it must run on the card as the reset left it, so the Working is looked up when its turn comes.
    this.#busy.set(id, (this.#busy.get(id) ?? 0) + 1);
    // The card as it was when this was queued: if it was removed or replaced by its turn, nothing runs.
    const generation = this.#removals.get(id) ?? 0;
    const run = (this.#queues.get(id) ?? Promise.resolve()).then(() => {
      if ((this.#removals.get(id) ?? 0) !== generation) throw new WorkspaceError(`The card ${id} was removed or replaced meanwhile; nothing was changed.`);
      return fn();
    });
    const done: Promise<void> = run.then(() => undefined, () => undefined).finally(() => {
      const n = (this.#busy.get(id) ?? 1) - 1;
      if (n > 0) this.#busy.set(id, n);
      else this.#busy.delete(id);
      if (this.#queues.get(id) === done) this.#queues.delete(id);
    });
    this.#queues.set(id, done);
    return run;
  }

  /** A binary key for a new file: free among the card's binaries, the files it lists and every uri it refers to, and
   * reserved on the spot (before any await) so nothing else takes it. */
  async #freeKey(id: CardId, w: Working, type: string, base: string, ext: string): Promise<string> {
    const taken = new NameSet([...(await this.#store.getBinaries(id)).assets.keys(), ...(w.record.assetFiles ?? []), ...referenced(w.record.card), ...w.reserved]);
    const key = assetKey(type, base, ext, taken);
    w.reserved.add(key);
    return key;
  }

  /**
   * Write a new binary for card `id`. The key is recorded in the stored record's assetFiles first, so a crash between
   * the two writes leaves a released orphan (left out of exports), never an unlisted file. Resolves false (and leaves
   * nothing) when the card was removed meanwhile.
   */
  async #writeFile(id: CardId, w: Working, key: string, bytes: Uint8Array): Promise<boolean> {
    const generation = this.#removals.get(id) ?? 0;
    const before = w.record;
    try {
      this.#writesOpen();
      w.record = { ...w.record, assetFiles: withAssetFiles(w.record, key) };
      const stored = await this.#store.getRecord(id);
      // Removed or replaced meanwhile: write nothing (a stale record would come back over the new card).
      if ((this.#removals.get(id) ?? 0) !== generation) return false;
      if (stored) await this.#store.putRecord({ ...stored, assetFiles: withAssetFiles(stored, key) });
      if ((this.#removals.get(id) ?? 0) !== generation) return false;
      this.#writesOpen();
      await this.#store.putBinary(id, key, bytes);
    } catch (e) {
      w.reserved.delete(key);
      const { assetFiles: _gone, ...rest } = w.record;
      w.record = before.assetFiles === undefined ? rest : { ...rest, assetFiles: before.assetFiles };
      throw e;
    }
    if ((this.#removals.get(id) ?? 0) === generation) return true;
    await this.#store.putBinary(id, key, undefined);
    return false;
  }

  /**
   * Add a file as a new asset (phase 3 §5.1): its bytes become the binary `embeded://assets/<type>/<folder>/<name>`
   * (core safePath and assetFolder, unique among the card's binaries), and an asset of `file.type` (the V4 asset
   * type: "icon", "background", "emotion", …) named after the file is appended, as one undoable edit. Undo removes
   * the asset; the binary stays, so redo finds it. Files over 512 MiB are refused and the card is unchanged.
   */
  async addAsset(id: CardId, file: { name: string; bytes: Uint8Array; type: string }): Promise<void> {
    this.#writable();
    this.#fits(file.name, file.bytes);
    const mine = structuredClone(file.bytes);
    return this.#exclusive(id, async (w) => {
      if (w.record.kind !== "card") throw new Error("A lorebook has no assets.");
      const { base, ext } = splitName(file.name);
      const key = await this.#freeKey(id, w, file.type, base, ext);
      if (!(await this.#writeFile(id, w, key, mine))) return;
      // Built after the awaits: an edit made meanwhile is part of the card the asset is added to.
      const card = w.record.card;
      const asset: JsonObject = { type: file.type, uri: key, name: base, ext };
      const data = card.data;
      const list = data && typeof data === "object" && !Array.isArray(data) ? data.assets : undefined;
      const ops: PatchOp[] = Array.isArray(list)
        ? [{ op: "add", path: pointer("data", "assets", list.length), value: asset }]
        : [{ op: "add", path: pointer("data", "assets"), value: [...assetsOf(card), asset] }];
      const { doc, inverse } = applyWithInverse(card, ops);
      this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: `Add asset ${base}`, decisions: [] });
    });
  }

  /**
   * Replace the file of asset `index`, as one undoable edit. Its bytes go to a NEW binary key and the asset's uri
   * points there, so undo points it back at the old file, which is never overwritten. The one exception is an icon
   * whose uri is `ccdefault:` (the card's picture, V4 §7.2): the picture itself is replaced (it must be a PNG), its
   * old bytes are kept in the undo step, and the thumbnail reloads (imageRev). Resolves with an info Change when the
   * file's content doesn't look like the asset's extension (the file is still taken).
   */
  async replaceAssetFile(id: CardId, index: number, bytes: Uint8Array): Promise<Change[]> {
    this.#writable();
    this.#fits(`The file for asset ${index + 1}`, bytes);
    const mine = structuredClone(bytes);
    return this.#exclusive(id, async () => {
      const { w, asset } = await this.#asset(id, index);
      const name = typeof asset.name === "string" ? asset.name : "";
      if (asset.uri === "ccdefault:" && asset.type === "icon") {
        if (!isPng(mine)) throw new Error("This icon is the card's picture, which must be a PNG file. The card is unchanged.");
        this.#writesOpen();
        const generation = this.#removals.get(id) ?? 0;
        const current = await this.#store.getImage(id);
        if ((this.#removals.get(id) ?? 0) !== generation) return [];
        const last = w.history.last?.image?.after;
        const before = last && current && sameBytes(last, current) ? last : current;
        this.#writesOpen();
        await this.#store.putBinary(id, IMAGE_KEY, mine);
        if ((this.#removals.get(id) ?? 0) !== generation) {
          await this.#store.putBinary(id, IMAGE_KEY, undefined);
          return [];
        }
        this.#change(id, w, w.record.card, w.record.upgrade, { ops: [], inverse: [], label: `Replace picture of ${name || "the main icon"}`, decisions: [], image: { before, after: mine } });
        this.#pictureChanged(id, w, true);
        return [];
      }
      const old = typeof asset.uri === "string" ? asset.uri : undefined;
      const fromUri = old?.startsWith("embeded://") ? splitName(old) : undefined;
      const ext = typeof asset.ext === "string" && /^[a-z0-9]+$/.test(asset.ext) ? asset.ext : (fromUri?.ext ?? "unknown");
      const base = fromUri?.base ?? (name || "asset");
      const key = await this.#freeKey(id, w, typeof asset.type === "string" ? asset.type : "other", base, ext);
      if (!(await this.#writeFile(id, w, key, mine))) return [];
      // The asset may have moved or changed while the file was written: then nothing points at the new file.
      const cur = await this.#asset(id, index);
      cur.w.record = { ...cur.w.record, assetFiles: withAssetFiles(cur.w.record, old, key) };
      if (cur.asset.uri !== asset.uri) throw new Error(`Asset ${index + 1} changed while its file was written; nothing was replaced. Try again.`);
      const ops: PatchOp[] = [{ op: "add", path: pointer("data", "assets", index, "uri"), value: key }];
      const { doc, inverse } = applyWithInverse(cur.w.record.card, ops);
      this.#change(id, cur.w, doc, cur.w.record.upgrade, { ops, inverse, label: `Replace file of ${name || `asset ${index + 1}`}`, decisions: [] });
      return contentMismatch(ext, mine, key);
    });
  }

  /** Remove asset `index` from the card, as one undoable edit. Its binary stays in the workspace (undo brings the asset
   * back with it); exports leave it out and list it as a loss. */
  async removeAsset(id: CardId, index: number): Promise<void> {
    this.#writable();
    return this.#exclusive(id, async () => {
      const { w, asset } = await this.#asset(id, index);
      const data = w.record.card.data;
      const ops: PatchOp[] = data && typeof data === "object" && !Array.isArray(data) && Array.isArray(data.assets)
        ? [{ op: "remove", path: pointer("data", "assets", index) }]
        : [{ op: "add", path: pointer("data", "assets"), value: assetsOf(w.record.card).filter((_, i) => i !== index) }];
      const { doc, inverse } = applyWithInverse(w.record.card, ops);
      w.record = { ...w.record, assetFiles: withAssetFiles(w.record, typeof asset.uri === "string" ? asset.uri : undefined) };
      const name = typeof asset.name === "string" && asset.name ? asset.name : `asset ${index + 1}`;
      this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: `Remove ${name}`, decisions: [] });
    });
  }

  canUndo(id: CardId): boolean {
    return (this.#open.get(id)?.history ?? this.#parked.get(id))?.canUndo ?? false;
  }

  canRedo(id: CardId): boolean {
    return (this.#open.get(id)?.history ?? this.#parked.get(id))?.canRedo ?? false;
  }

  /** Record decisions (and apply `ops`) as one undoable step. */
  #decide(id: CardId, w: Working, sidecar: UpgradeSidecar, decided: { changeId: string; decision: Decision }[], ops: PatchOp[], label: string): void {
    const steps: DecisionStep[] = decisionSteps(sidecar, decided);
    const { doc, inverse } = applyWithInverse(w.record.card, ops);
    this.#change(id, w, doc, withDecisionStates(sidecar, steps, "after"), { ops: [...ops], inverse, label, decisions: steps });
  }

  /** The working copy and the pending judgement `changeId`; throws if it isn't one. */
  async #pending(id: CardId, changeId: string) {
    this.#writable();
    const w = await this.#require(id);
    const change = judgementOf(w.record.upgrade, changeId);
    const sidecar = w.record.upgrade!;
    requirePending(sidecar, changeId);
    return { w, change, sidecar };
  }

  /** Keep the provisional value; the card is unchanged. Undoable (the judgement goes back to pending). */
  async accept(id: CardId, changeId: string): Promise<void> {
    const { w, change, sidecar } = await this.#pending(id, changeId);
    this.#decide(id, w, sidecar, [{ changeId, decision: { kind: "accept" } }], [], `Accept: ${change.step}`);
  }

  /** Apply the judgement's alternatives[0] as an undoable edit. */
  async reject(id: CardId, changeId: string): Promise<void> {
    const { w, change, sidecar } = await this.#pending(id, changeId);
    this.#decide(id, w, sidecar, [{ changeId, decision: { kind: "reject" } }], rejectOps(change), `Reject: ${change.step}`);
  }

  /** Set the judged value to `value` as an undoable edit. */
  async editDecision(id: CardId, changeId: string, value: Json): Promise<void> {
    const mine = structuredClone(value);
    const { w, change, sidecar } = await this.#pending(id, changeId);
    this.#decide(id, w, sidecar, [{ changeId, decision: { kind: "edit", value: mine } }], editOps(w.record.card, change, mine), `Edit: ${change.step}`);
  }

  /** Accept every pending judgement of `step`, as one undoable step. Nothing pending there: nothing happens. */
  async acceptStep(id: CardId, step: string): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const sidecar = w.record.upgrade;
    if (!sidecar) throw new Error("This card has no upgrade review.");
    const ids = pendingInStep(sidecar, step);
    if (!ids.length) return;
    this.#decide(id, w, sidecar, ids.map((changeId) => ({ changeId, decision: { kind: "accept" } })), [], `Accept all: ${step}`);
  }

  /** Drop the sidecar, leaving a plain V4 card. Throws while any judgement is pending. Not undoable. */
  async finishReview(id: CardId): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const sidecar = w.record.upgrade;
    if (!sidecar) return;
    if (sidecar.pending.length) throw new Error(`${sidecar.pending.length} judgement(s) still need a decision.`);
    // The decisions can no longer be undone (there is no sidecar to restore), so the history goes too.
    w.history = this.#newHistory();
    this.#change(id, w, w.record.card, undefined);
  }

  /** The decisions file of main §10.1 for this card (empty decisions when there is no review). */
  async decisionsFile(id: CardId): Promise<Uint8Array> {
    const w = await this.#require(id);
    return encodeDecisions(decisionsFileOf(w.record.upgrade));
  }

  /**
   * Apply a decisions file (main §10.1, the CLI's --decisions format) to the cards `ids`. Only judgements still
   * pending are touched, and only where the key matches (same step, same value, same place). Each changed card gets
   * one undo step. Cards made in the editor, and cards no longer here, are skipped; a card that fails is left as it
   * was and the others go on. A file that isn't JSON, isn't a decisions file or has another version throws
   * DecisionsFileError before anything changes.
   */
  async applyDecisionsFile(ids: CardId[], bytes: Uint8Array): Promise<DecisionsApplied> {
    this.#writable();
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new DecisionsFileError("the file is not JSON");
    }
    const { decisions } = parseDecisionsFile(json);
    const total = Object.keys(decisions).length;
    const landed = new Set<string>();
    let cards = 0;
    const failed: CardId[] = [];
    for (const id of ids) {
      if (this.#originOfId(id) !== "imported") continue;
      try {
        const used = await this.#exclusive(id, async (w) => this.#applyDecisions(id, w, decisions));
        if (used.length === 0) continue;
        cards++;
        for (const key of used) landed.add(key);
      } catch {
        // Removed or replaced meanwhile, storage failed, or a decision that no longer applies: this card stays as it was.
        failed.push(id);
      }
    }
    return { applied: landed.size, total, cards, unmatched: total - landed.size, failed };
  }

  /** Decide every pending judgement of the card whose key has a decision, as one undo step; the keys used. */
  #applyDecisions(id: CardId, w: Working, decisions: Readonly<Record<string, Decision>>): string[] {
    const sidecar = w.record.upgrade;
    if (!sidecar) return [];
    // A crafted backup's ids aren't length-capped: a name set, as withDecisionStates keeps them (phase 19).
    const pending = new NameSet(sidecar.pending);
    const decided: { changeId: string; decision: Decision }[] = [];
    const used: string[] = [];
    const ops: PatchOp[] = [];
    let doc = w.record.card;
    for (const change of sidecar.report.changes) {
      if (change.kind !== "judgement" || !pending.has(change.id)) continue;
      const key = decisionKey(change);
      if (!Object.hasOwn(decisions, key)) continue;
      const decision = structuredClone(decisions[key]!);
      // Built against the card as the earlier decisions leave it (core applyDecisions' rule).
      const step = decision.kind === "reject" ? rejectOps(change) : decision.kind === "edit" ? editOps(doc, change, decision.value) : [];
      doc = applyPatch(doc, step);
      ops.push(...step);
      decided.push({ changeId: change.id, decision });
      used.push(key);
    }
    if (decided.length === 0) return [];
    this.#decide(id, w, sidecar, decided, ops, "Apply decisions file");
    return used;
  }

  async #original(id: CardId): Promise<OriginalRecord> {
    this.#requireOriginal(id);
    const original = await this.#store.getOriginal(id);
    if (!original) throw new Error(`There is no original for card ${id}.`);
    return original;
  }

  /** The imported file, byte for byte, under its own name. */
  async downloadOriginal(id: CardId): Promise<{ name: string; bytes: Uint8Array }> {
    const original = await this.#original(id);
    return { name: original.fileName, bytes: original.bytes };
  }

  /** Lift the original again: card, binaries and sidecar replaced, history cleared. The original is not touched. */
  async reset(id: CardId): Promise<void> {
    this.#writable();
    // After the card's asset operations (an in-flight picture or file write): the reset must not leave their writes behind.
    await this.#exclusive(id, () => this.#resetNow(id));
  }

  async #resetNow(id: CardId): Promise<void> {
    const generation = this.#removals.get(id) ?? 0;
    await this.#require(id);
    const removed = (): boolean => (this.#removals.get(id) ?? 0) !== generation;
    const lifted = liftOriginal(await this.#original(id));
    const fresh = recordOf(id, lifted, this.#now());
    const binaries = fresh.binaries;
    const record = { ...fresh.record, summary: { ...fresh.record.summary, imageRev: this.#nextImageRev(id) } };
    const lost = "The card was not reset.";
    await this.#mayWrite(lost);
    // From here on no change may land on the old copy: its autosave could be written after the replacement.
    this.#replacing.add(id);
    try {
      await this.#autosave.flush(id);
      // Removed while we waited: don't write or resurrect it.
      if (removed()) return;
      // The lifting and the flush take time: the lock may have moved on meanwhile.
      await this.#mayWrite(lost);
      if (removed()) return;
      // No autosave of the old copy may land over the replacement while it is written.
      this.#autosave.forget(id);
      await this.#store.replaceCard(record, binaries);
    } finally {
      this.#replacing.delete(id);
    }
    if (removed()) return;
    this.#autosave.forget(id);
    this.#parked.delete(id);
    this.#open.set(id, { record, history: this.#newHistory(), reserved: new NameSet() });
    this.#summaries.set(id, record.summary);
    this.#events.emit({ type: "cardChanged", id });
    this.#events.emit({ type: "listChanged" });
  }

  /** How a fresh lift of the original with the running core differs from the working card, field by field. */
  async reupgrade(id: CardId): Promise<DiffEntry[]> {
    const w = await this.#require(id);
    const lifted = liftOriginal(await this.#original(id));
    return diff(w.record.card, lifted.doc);
  }

  /**
   * Take the chosen re-upgrade entries into the card, as one undoable edit. The diff is recomputed against the
   * working card and the entries whose paths were chosen are taken from it, in diff order, each against the document
   * the earlier ones leave (core takeDiff's rule). A chosen path the fresh diff no longer has is skipped, so after a
   * take the caller should call reupgrade() again for the rest.
   */
  async takeReupgrade(id: CardId, entries: DiffEntry[]): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const chosen = new Set(entries.map((e) => e.path));
    const lifted = liftOriginal(await this.#original(id)).doc;
    // Read after the await: an edit made meanwhile is part of the card the diff is taken against.
    const card = w.record.card;
    const fresh = diff(card, lifted).filter((e) => chosen.has(e.path));
    const ops = takeOps(card, fresh);
    if (!ops.length) return;
    const { doc, inverse } = applyWithInverse(card, ops);
    this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: "Take from re-upgrade", decisions: [] });
  }

  /** The export item of card `id` (undefined when it or its original is gone); `stored`: its binaries, when the caller
   * has read them already. */
  async #exportItem(id: CardId, stored?: Binaries): Promise<ExportItem | undefined> {
    const w = await this.#working(id);
    if (!w) return undefined;
    const origin = originOf(w.record);
    if (origin !== "imported") {
      return { id, name: w.record.summary.name || "Untitled", kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, stored ?? (await this.#store.getBinaries(id))), original: undefined, origin };
    }
    const original = await this.#store.getOriginal(id);
    if (!original) return undefined;
    return { id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, stored ?? (await this.#store.getBinaries(id))), original };
  }

  /** V4 files for `ids`: exportCards with target "v4" (kept for its callers). */
  async exportV4(ids: CardId[], options: { format: OutputFormat; provenance: boolean }): Promise<ExportResult> {
    return this.exportCards(ids, { ...options, target: "v4" });
  }

  /**
   * Files for `ids` in `options.target` (working copies, so unsaved edits are included); see the module's
   * exportCards. A lorebook is written as JSON, and as V4 when the target is "v4+v31".
   */
  async exportCards(ids: CardId[], options: { format: OutputFormat; target: Target; provenance: boolean; v4Only?: "keep" | "drop"; tidyMacros?: boolean }): Promise<ExportResult> {
    const items: ExportItem[] = [];
    const missing: ExportResult["failed"] = [];
    for (const id of ids) {
      const item = await this.#exportItem(id);
      if (!item) {
        missing.push({ id, name: (await this.#working(id))?.record.summary.name ?? id, reason: "The card is no longer in the workspace." });
        continue;
      }
      items.push(item);
    }
    const result = exportCards(items, ids.length, options);
    return { files: result.files, failed: [...missing, ...result.failed] };
  }

  /**
   * The changes exportCards would record for this card in `options` (provenance, assets, binaries, down-conversion),
   * from the working copy, through the same core path; no bytes are written. Throws what the export would fail with.
   */
  async previewExport(id: CardId, options: { format: OutputFormat; target: Target; provenance?: boolean; v4Only?: "keep" | "drop"; tidyMacros?: boolean }): Promise<Change[]> {
    const w = await this.#require(id);
    // Read once: the released losses and the item come from the same binaries.
    const stored = await this.#store.getBinaries(id);
    const item = await this.#exportItem(id, stored);
    if (!item) throw new Error(`no card ${id}`);
    return [...releasedLosses(w.record, stored), ...previewChanges(item, { ...options, provenance: options.provenance ?? false })];
  }

  /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
  async backup(): Promise<{ name: string; bytes: Uint8Array }> {
    const cards: StoredCard[] = [];
    for (const s of await this.summaries()) {
      const w = await this.#working(s.id);
      const origin = w && originOf(w.record);
      const original = origin === "imported" ? await this.#store.getOriginal(s.id) : undefined;
      if (!w || (!original && origin === "imported")) throw new Error(`Card ${s.id} is missing its ${w ? "original" : "record"}; the backup was not made.`);
      cards.push({ record: w.record, ...(original ? { original } : {}), binaries: await this.#store.getBinaries(s.id) });
    }
    const now = this.#now();
    return { name: `ccedit-backup-${now.slice(0, 10)}.zip`, bytes: backupZip(cards, now) };
  }

  /**
   * Add the cards of a backup. An id already here asks `onConflict`: "replace" overwrites that card (its unsaved
   * edits and history are dropped), "keep-both" restores under a new id. Throws BackupError for a file that isn't a
   * backup or has a newer format; a bad card fails only itself.
   */
  async restore(bytes: Uint8Array, onConflict: (id: CardId, name: string) => Promise<"replace" | "keep-both">): Promise<ImportResult> {
    this.#writable();
    await this.#mayWrite("Nothing was restored.");
    const backup = readBackup(bytes);
    const result: ImportResult = { imported: [], duplicates: [], failed: [] };
    const stopped = () => `The restore stopped after ${result.imported.length} of ${backup.cards.length} cards; restore the rest in the tab that edits now.`;
    try {
      for (const entry of backup.cards) {
        if (!entry.ok) {
          result.failed.push({ fileName: entry.fileName, reason: entry.reason });
          continue;
        }
        let card = entry.card;
        const id = card.record.id;
        let replacing = false;
        try {
          // A tab that lost the lock asks nothing more: the next card waits here or stops the restore.
          await this.#mayWrite(stopped());
          if (this.#open.has(id) || (await this.#store.getRecord(id))) {
            try {
              if ((await onConflict(id, card.record.summary.name)) === "keep-both") card = withId(card, this.#uuid());
              else replacing = true;
            } catch (e) {
              result.failed.push({ fileName: `cards/${id}`, reason: `Restore of this card was cancelled: ${message(e)}` });
              continue;
            }
          }
          // The answer may have come long after the question: is this tab still the editor?
          await this.#mayWrite(stopped());
          if (replacing) {
            // After the card's running asset operations and picture undo/redo (their writes must land before the
            // replacement, never after it).
            const replacement = card;
            await this.#queued(id, async () => {
              await this.#mayWrite(stopped());
              // From here on no change may land on the old copy (its autosave could follow the replacement).
              this.#replacing.add(id);
              try {
                // An autosave of the old working copy must land before the replacement, never after it.
                await this.#autosave.flush(id);
                await this.#mayWrite(stopped());
                this.#autosave.forget(id);
                // New binaries under the same id: the thumbnail must load them.
                card = { ...replacement, record: { ...replacement.record, summary: { ...replacement.record.summary, imageRev: this.#nextImageRev(id) } } };
                await this.#store.putCard(card);
              } finally {
                this.#replacing.delete(id);
              }
              // The stored card is replaced: drop the working copy, its unsaved edits and its history.
              this.#autosave.forget(id);
              this.#open.delete(id);
              this.#parked.delete(id);
              this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
              this.#queues.delete(id);
            });
          } else {
            // An operation still queued for a card that had this id (removed since) must not run on the new one.
            // A fresh queue with it: operations on the restored card never wait for ones queued for the old one.
            this.#removals.set(card.record.id, (this.#removals.get(card.record.id) ?? 0) + 1);
            this.#queues.delete(card.record.id);
            await this.#store.putCard(card);
          }
        } catch (e) {
          if (e instanceof NotEditorError || e instanceof LockWaitError) throw e;
          result.failed.push({ fileName: card.original?.fileName ?? `cards/${id}`, reason: `The workspace couldn't store it: ${message(e)}` });
          continue;
        }
        this.#summaries.set(card.record.id, card.record.summary);
        result.imported.push(card.record.id);
        this.#events.emit({ type: "cardChanged", id: card.record.id });
      }
    } finally {
      if (result.imported.length) this.#events.emit({ type: "listChanged" });
    }
    return result;
  }

  /** Delete the workspace copies (record, original, binaries). Imported files elsewhere are not touched. */
  async remove(ids: CardId[]): Promise<void> {
    this.#writable();
    for (const id of ids) {
      this.#autosave.forget(id);
      this.#open.delete(id);
      this.#parked.delete(id);
      this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
      this.#summaries.delete(id);
    }
    // Their running asset operations (now stopping: the generation moved) finish before the records go.
    await Promise.all(ids.map((id) => this.#queued(id, async () => undefined)));
    await this.#store.remove(ids);
    this.#events.emit({ type: "listChanged" });
  }

  /**
   * Forget every working copy and its undo/redo history WITHOUT writing them, so the next card() reads the store.
   * For a tab that becomes the editor after another tab edited: its stale copies must not overwrite those edits.
   * Emits listChanged, and cardChanged for each card that was open.
   */
  async reload(): Promise<void> {
    // Synchronous up to the first await: nothing stale can be written once reload() has been called, and an edit
    // queued before it (an older `since`) is refused.
    this.#reloads++;
    const ids = [...this.#open.keys()];
    for (const id of ids) this.#autosave.forget(id);
    this.#open.clear();
    this.#parked.clear();
    await this.#loadSummaries();
    this.#events.emit({ type: "listChanged" });
    for (const id of ids) this.#events.emit({ type: "cardChanged", id });
  }

  /** Write every pending autosave now (switching cards, page hidden, before a hand-over). Writes nothing while paused. */
  async flush(): Promise<void> {
    await this.#autosave.flush();
  }

  /**
   * Hold every autosave back (the lock is checking whether another tab took over): edits still apply in memory and
   * their cards stay "pending", but nothing is written until resumeWrites(), which schedules them.
   */
  pauseWrites(): void {
    this.#autosave.pause();
  }

  resumeWrites(): void {
    this.#autosave.resume();
    for (const wake of this.#resumed.splice(0)) wake();
  }

  /** Asked right before each autosave write; returning false holds it back like pauseWrites() (the web app passes
   * a check of its editor lock, so a write due right after a stall waits for the lock's check). Binary writes, restore
   * and reset ask the same check (#writesOpen, #mayWrite). */
  setWriteCheck(check: (() => boolean) | undefined): void {
    this.#autosave.setCheck(check);
  }

  /**
   * Resolves when this tab may write now; throws NotEditorError (with `detail`) when it may not. It asks the same
   * check as autosave and the binary writes (#writesOpen). While writes are paused (the lock is checking after a
   * stall) it waits for resumeWrites(), then asks again: back as the editor it goes on; read-only it throws.
   */
  async #mayWrite(detail: string): Promise<void> {
    for (;;) {
      // held() runs the check first: it may notice a stall and pause writes.
      if (!this.#autosave.held()) return;
      if (!this.#autosave.paused) throw new NotEditorError(detail);
      await this.#untilResumed();
    }
  }

  /** Waits for resumeWrites(), at most LOCK_WAIT_MS: a lock check that never ends must not hang a restore. */
  #untilResumed(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const wake = (): void => {
        globalThis.clearTimeout(timer);
        resolve();
      };
      const timer = globalThis.setTimeout(() => {
        this.#resumed = this.#resumed.filter((w) => w !== wake);
        reject(new LockWaitError());
      }, LOCK_WAIT_MS);
      this.#resumed.push(wake);
    });
  }

  /** Cards with changes not yet stored (waiting, being written, or failed). */
  unsaved(): CardId[] {
    return this.#autosave.unsaved();
  }

  /**
   * Drop idle working copies from memory: every open card that is not in `keep` (the web app passes the shown
   * card), has nothing waiting to be stored (unsaved() doesn't list it) and no asset operation running. Their undo
   * histories stay (bounded by History's caps), so undo still works when the card is shown again; card() then reads
   * it back from the store. Returns the evicted ids.
   */
  evictIdle(keep: readonly CardId[]): CardId[] {
    const kept = new Set([...keep, ...this.#autosave.unsaved()]);
    const evicted: CardId[] = [];
    for (const [id, w] of this.#open) {
      if (kept.has(id) || (this.#busy.get(id) ?? 0) > 0) continue;
      this.#open.delete(id);
      this.#parked.set(id, w.history);
      evicted.push(id);
    }
    return evicted;
  }

  /** How many working copies are in memory (tests and diagnostics). */
  get openCount(): number {
    return this.#open.size;
  }
}
