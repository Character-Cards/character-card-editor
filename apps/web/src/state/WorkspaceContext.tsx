import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PatchOp } from "@ccedit/core";
import { EditorLock } from "@ccedit/workspace";
import type {
  CardId, CardRecord, CardSummary, EditorLockOptions, LockChannel, LockState, SaveState, StorageMode, Workspace,
} from "@ccedit/workspace";
import type { EditorTab, Selection } from "./selection.ts";

/** A LockChannel over a real BroadcastChannel (an adapter: the DOM type's onmessage takes a MessageEvent).
 * Posting after close is ignored, so a lock stopped after its channel closed doesn't throw. */
export function broadcastLockChannel(name: string): LockChannel {
  const bc = new BroadcastChannel(name);
  let closed = false;
  const channel: LockChannel = {
    postMessage: (m) => { if (!closed) bc.postMessage(m); },
    onmessage: null,
    close: () => { closed = true; bc.close(); },
  };
  bc.onmessage = (e: MessageEvent) => channel.onmessage?.({ data: e.data });
  return channel;
}

/** The page's editing lock: before handing over, buffered field drafts are committed, then pending autosaves written. */
export function pageLock(
  workspace: Workspace,
  flushRef: { current: (() => Promise<void>) | null },
  channel: LockChannel,
  options: Partial<EditorLockOptions> = {},
): EditorLock {
  return new EditorLock(channel, {
    ...options,
    beforeHandOver: async () => { await flushRef.current?.(); await workspace.flush(); },
  });
}

export interface SelectionApi extends Selection {
  /** Show a card (keeps the tab; the editor falls back to the card's first tab when it has no such tab). */
  selectCard(id: CardId | undefined): void;
  setTab(tab: EditorTab): void;
  /** Show a card's field: switch to `tab` and focus the control whose data-path covers `path`. */
  openField(id: CardId, tab: EditorTab, path: string): void;
  /** Cards ticked in the list (multi-select for export, backup and removal). */
  selected: CardId[];
  setSelected(ids: readonly CardId[]): void;
}

interface ContextValue {
  workspace: Workspace;
  lockState: LockState;
  lockReady: boolean;
  takeOver(): void;
  saveStates: ReadonlyMap<CardId, SaveState>;
  /** Bumped after the workspace re-reads the store (taking the editor role back from another tab). */
  generation: number;
  selection: SelectionApi;
  registerFlush(fn: () => Promise<void> | void, discard?: () => void): () => void;
  flushEdits(): Promise<void>;
}

const Ctx = createContext<ContextValue | null>(null);

function useCtx(): ContextValue {
  const v = use(Ctx);
  if (!v) throw new Error("WorkspaceProvider is missing");
  return v;
}

export interface WorkspaceProviderProps {
  workspace: Workspace;
  /** The single-editing-tab lock; the provider starts it, and stops it on unmount and on pagehide.
   * null: no lock, this tab is the editor (tests). */
  lock: EditorLock | null;
  children: ReactNode;
  /** Set to the function that commits every buffered field draft (the lock's beforeHandOver calls it before workspace.flush()). */
  flushRef?: { current: (() => Promise<void>) | null };
  initialSelection?: { selected: CardId[]; current: CardId | undefined };
}

export function WorkspaceProvider({ workspace, lock, children, flushRef, initialSelection }: WorkspaceProviderProps) {
  const [lockState, setLockState] = useState<LockState>(lock ? "read-only" : "editor");
  const [lockReady, setLockReady] = useState(lock === null);
  const [saveStates, setSaveStates] = useState<ReadonlyMap<CardId, SaveState>>(new Map());
  const [generation, setGeneration] = useState(0);
  const [sel, setSel] = useState<Selection>({ current: initialSelection?.current, tab: "character", path: undefined, nonce: 0 });
  const [selected, setSelectedState] = useState<CardId[]>(initialSelection?.selected ?? []);
  const flushers = useRef(new Set<() => Promise<void> | void>());
  const discarders = useRef(new Set<() => void>());

  useEffect(() => {
    if (!lock) return;
    let live = true;
    let previous: LockState | undefined;
    const apply = (s: LockState) => {
      if (!live) return;
      if (previous === "read-only" && s === "editor") {
        // Another tab edited while this one was read-only: drop the working copies and re-read the store.
        void workspace.reload().then(() => { if (live) setGeneration((g) => g + 1); });
      }
      // Lost the lock: a hand-over already flushed (beforeHandOver); a tab that was frozen holds stale pending
      // autosaves that must not overwrite the other tab's edits. reload() drops them unwritten and re-reads the store.
      // (Editing controls are disabled at once through useLock().readOnly.)
      if (s === "read-only") {
        for (const d of [...discarders.current]) d(); // buffered drafts are dropped, never committed
        void workspace.reload().then(() => { if (live) setGeneration((g) => g + 1); });
      }
      previous = s;
      setLockState(s);
    };
    const off = lock.onChange(apply);
    lock.start().then((s) => { if (live) { apply(s); setLockReady(true); } }, () => { if (live) setLockReady(true); });
    // A reloaded or closed tab says goodbye at once, so the next one can edit without waiting for the timeout.
    const onPageHide = () => lock.stop();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      live = false;
      off();
      window.removeEventListener("pagehide", onPageHide);
      lock.stop();
    };
  }, [workspace, lock]);

  useEffect(() => workspace.on((e) => {
    if (e.type === "saveState") setSaveStates((m) => new Map(m).set(e.id, e.state));
    else if (e.type === "listChanged") {
      // A removed card leaves the selection and the ticks.
      void workspace.summaries().then((list) => {
        const ids = new Set(list.map((s) => s.id));
        setSel((s) => (s.current !== undefined && !ids.has(s.current) ? { ...s, current: undefined, path: undefined } : s));
        setSelectedState((c) => (c.every((id) => ids.has(id)) ? c : c.filter((id) => ids.has(id))));
      });
    }
  }), [workspace]);

  useEffect(() => {
    // §4.2: ask for persistent storage. Firefox may never settle the promise from file://, so it is not awaited.
    if (workspace.mode !== "idb") return;
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage?.persisted || !storage.persist) return;
    storage.persisted().then((p) => { if (!p) void storage.persist().catch(() => undefined); }, () => undefined);
  }, [workspace]);

  // Switching cards writes the previous card's pending autosave at once (§4.2) ...
  const previousCard = useRef<CardId | undefined>(sel.current);
  useEffect(() => {
    if (previousCard.current !== undefined && previousCard.current !== sel.current) void workspace.flush();
    previousCard.current = sel.current;
  }, [sel.current, workspace]);

  // ... and so does hiding the page.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void workspace.flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [workspace]);

  const registerFlush = useCallback((fn: () => Promise<void> | void, discard?: () => void) => {
    flushers.current.add(fn);
    if (discard) discarders.current.add(discard);
    return () => { flushers.current.delete(fn); if (discard) discarders.current.delete(discard); };
  }, []);
  const flushEdits = useCallback(async () => { await Promise.all([...flushers.current].map((fn) => fn())); }, []);
  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = flushEdits;
    return () => { flushRef.current = null; };
  }, [flushRef, flushEdits]);
  const takeOver = useCallback(() => lock?.takeOver(), [lock]);

  const selection = useMemo<SelectionApi>(() => ({
    ...sel,
    selectCard: (id) => {
      void flushEdits();
      setSel((s) => ({ ...s, current: id, path: undefined }));
    },
    setTab: (tab) => setSel((s) => ({ ...s, tab, path: undefined })),
    openField: (id, tab, path) => {
      if (id !== sel.current) void flushEdits();
      setSel((s) => ({ current: id, tab, path, nonce: s.nonce + 1 }));
    },
    selected,
    setSelected: (ids) => setSelectedState([...ids]),
  }), [sel, selected, flushEdits]);

  const value = useMemo<ContextValue>(() => ({
    workspace, lockState, lockReady, takeOver, saveStates, generation, selection, registerFlush, flushEdits,
  }), [workspace, lockState, lockReady, takeOver, saveStates, generation, selection, registerFlush, flushEdits]);

  return <Ctx value={value}>{children}</Ctx>;
}

export function useWorkspace(): Workspace {
  return useCtx().workspace;
}

/** The card list, kept current by listChanged / cardChanged events. undefined while loading. */
export function useSummaries(): CardSummary[] | undefined {
  const { workspace, generation } = useCtx();
  const [list, setList] = useState<CardSummary[] | undefined>();
  useEffect(() => {
    let live = true;
    let seq = 0;
    const load = () => {
      const n = ++seq;
      void workspace.summaries().then((s) => { if (live && n === seq) setList(s); });
    };
    load();
    const off = workspace.on((e) => { if (e.type === "listChanged" || e.type === "cardChanged") load(); });
    return () => { live = false; off(); };
  }, [workspace, generation]);
  return list;
}

/** One card's working copy (never mutate it), re-read on its cardChanged events. undefined while loading or absent. */
export function useCard(id: CardId | undefined): CardRecord | undefined {
  const { workspace, generation } = useCtx();
  const [state, setState] = useState<{ id: CardId; record: CardRecord | undefined } | undefined>();
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    let seq = 0;
    const load = () => {
      const n = ++seq;
      void workspace.card(id).then((record) => { if (live && n === seq) setState({ id, record }); });
    };
    load();
    const off = workspace.on((e) => {
      if ((e.type === "cardChanged" && e.id === id) || e.type === "listChanged") load();
    });
    return () => { live = false; off(); };
  }, [workspace, id, generation]);
  return id !== undefined && state?.id === id ? state.record : undefined;
}

export function useSaveState(id: CardId | undefined): SaveState {
  const { workspace, saveStates } = useCtx();
  if (id === undefined) return "saved";
  return saveStates.get(id) ?? workspace.saveState(id);
}

/** Ids whose last write failed (§4.2: the card stays in memory and a banner offers a backup). */
export function useFailedSaves(): CardId[] {
  const { saveStates } = useCtx();
  return [...saveStates].filter(([, s]) => s === "failed").map(([id]) => id);
}

/** Where cards are kept; the workspace never changes mode while open, so it is read once. */
export function useStorageMode(): StorageMode {
  return useCtx().workspace.mode;
}

export interface LockApi {
  state: LockState;
  /** Every editing control is disabled while true: the lock hasn't settled, another tab edits, or the
   * database was written by a newer version of the editor (workspace.readOnly). */
  readOnly: boolean;
  /** Read-only because another tab edits (the read-only notice with Take over shows). */
  blocked: boolean;
  takeOver(): void;
}

export function useLock(): LockApi {
  const { workspace, lockState, lockReady, takeOver } = useCtx();
  const blocked = lockReady && lockState !== "editor";
  return { state: lockState, readOnly: workspace.readOnly || !lockReady || lockState !== "editor", blocked, takeOver };
}

export function useSelection(): SelectionApi {
  return useCtx().selection;
}

/** For buffered fields: register a function that commits the field's pending text now (before undo, card switch). */
export function useFlushRegistry(): { register(fn: () => Promise<void> | void, discard?: () => void): () => void; flush(): Promise<void> } {
  const { registerFlush, flushEdits } = useCtx();
  return useMemo(() => ({ register: registerFlush, flush: flushEdits }), [registerFlush, flushEdits]);
}

/** workspace.edit for one card; does nothing while read-only or for no ops. */
export function useEdit(id: CardId | undefined): (ops: PatchOp[], label: string) => Promise<void> {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  return useCallback(async (ops, label) => {
    if (id === undefined || readOnly || ops.length === 0) return;
    await workspace.edit(id, ops, label);
  }, [workspace, id, readOnly]);
}
