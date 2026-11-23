import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { PatchOp } from "@ccedit/core";
import { EditorLock, LOCK_WAIT_MS } from "@ccedit/workspace";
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

/** What the page does when it is shown again; tests replace reload. */
export const page = { reload: (): void => globalThis.location.reload() };

/**
 * pageshow: a page restored from the back/forward cache comes back with its lock stopped and its channel closed, yet
 * still believing it is the editor. It must load afresh instead.
 */
export function pageShowHandler(reload: () => void): (e: { persisted: boolean }) => void {
  return (e) => { if (e.persisted) reload(); };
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
  /** A hand-over to another tab is running: input is blocked while drafts are committed and flushed. */
  handingOver: boolean;
  takeOver(): void;
  saveStates: ReadonlyMap<CardId, SaveState>;
  /** Bumped after the workspace re-reads the store (taking the editor role back from another tab). */
  generation: number;
  selection: SelectionApi;
  registerFlush(fn: () => Promise<void> | void, discard?: () => void, pending?: () => boolean): () => void;
  flushEdits(): Promise<void>;
  flushError: string | undefined;
  reportFlushError(e: unknown): void;
  dismissFlushError(): void;
  /** A stall check ended read-only while this tab had unsaved edits or drafts: they were dropped. */
  lostUnsaved: boolean;
  dismissLostUnsaved(): void;
  /** The lock's state once it is not "checking" (resolves at once otherwise); "editor" without a lock. */
  settled(): Promise<LockState>;
}

const Ctx = createContext<ContextValue | null>(null);

function useCtx(): ContextValue {
  const v = use(Ctx);
  if (!v) throw new Error("WorkspaceProvider is missing");
  return v;
}

export interface WorkspaceProviderProps {
  workspace: Workspace;
  /** The single-editing-tab lock; the provider starts it, and stops it on unmount and on pagehide. A function makes
   * a fresh lock (with its own channel) each time the provider's effect starts, as StrictMode restarts it.
   * null: no lock, this tab is the editor (tests). */
  lock: EditorLock | (() => EditorLock) | null;
  children: ReactNode;
  /** Set to the function that commits every buffered field draft (the lock's beforeHandOver calls it before workspace.flush()). */
  flushRef?: { current: (() => Promise<void>) | null };
  initialSelection?: { selected: CardId[]; current: CardId | undefined };
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function WorkspaceProvider({ workspace, lock, children, flushRef, initialSelection }: WorkspaceProviderProps) {
  const [lockState, setLockState] = useState<LockState>(lock ? "read-only" : "editor");
  const [lockReady, setLockReady] = useState(lock === null);
  const [handingOver, setHandingOver] = useState(false);
  const [saveStates, setSaveStates] = useState<ReadonlyMap<CardId, SaveState>>(new Map());
  const [generation, setGeneration] = useState(0);
  const [sel, setSel] = useState<Selection>({ current: initialSelection?.current, tab: "character", path: undefined, nonce: 0 });
  const [selected, setSelectedState] = useState<CardId[]>(initialSelection?.selected ?? []);
  const [flushError, setFlushError] = useState<string | undefined>();
  const [lostUnsaved, setLostUnsaved] = useState(false);
  const flushers = useRef(new Set<() => Promise<void> | void>());
  const discarders = useRef(new Set<() => void>());
  const pendings = useRef(new Set<() => boolean>());
  const activeLock = useRef<EditorLock | null>(null);
  const saveStatesRef = useRef(saveStates);
  saveStatesRef.current = saveStates;

  const registerFlush = useCallback((fn: () => Promise<void> | void, discard?: () => void, pending?: () => boolean) => {
    flushers.current.add(fn);
    if (discard) discarders.current.add(discard);
    if (pending) pendings.current.add(pending);
    return () => {
      flushers.current.delete(fn);
      if (discard) discarders.current.delete(discard);
      if (pending) pendings.current.delete(pending);
    };
  }, []);
  const flushEdits = useCallback(async () => { await Promise.all([...flushers.current].map((fn) => fn())); }, []);
  const reportFlushError = useCallback((e: unknown) => setFlushError(`An edit couldn't be committed: ${messageOf(e)}`), []);
  const dismissFlushError = useCallback(() => setFlushError(undefined), []);
  const dismissLostUnsaved = useCallback(() => setLostUnsaved(false), []);
  /** Commit every draft, then write every pending autosave (page hidden or closing); a failure is shown. */
  const saveAll = useCallback(async () => {
    try {
      await flushEdits();
    } catch (e) {
      reportFlushError(e);
    }
    await workspace.flush();
  }, [flushEdits, reportFlushError, workspace]);
  const saveAllRef = useRef(saveAll);
  saveAllRef.current = saveAll;

  useEffect(() => {
    if (!lock) return;
    const current = typeof lock === "function" ? lock() : lock;
    activeLock.current = current;
    let live = true;
    let previous: LockState | undefined;
    const reload = () => { void workspace.reload().then(() => { if (live) setGeneration((g) => g + 1); }); };
    // A write due right after a stall asks the lock first, so it waits for the check instead of racing it.
    workspace.setWriteCheck(() => current.check() === "editor");
    const apply = (s: LockState) => {
      if (!live) return;
      if (s === "checking") {
        // Not sure this tab is still the editor: keep everything in memory, write nothing until the check ends.
        // (Input is blocked through useLock().readOnly; drafts stay as they are.)
        workspace.pauseWrites();
      } else if (s === "editor") {
        // Another tab edited while this one was read-only: drop the working copies and re-read the store.
        // Back from a check nothing changed elsewhere: nothing is dropped.
        if (previous === "read-only") reload();
        workspace.resumeWrites();
      } else {
        // Lost the lock: a hand-over already flushed (beforeHandOver); a tab that was frozen holds stale pending
        // autosaves that must not overwrite the other tab's edits. reload() drops them unwritten (at once, before
        // writes resume) and re-reads the store.
        setHandingOver(false);
        // After a stall, say so if anything is dropped here (a hand-over saved everything first).
        if (previous === "checking" && ([...pendings.current].some((p) => p()) || workspace.unsaved().length > 0)) setLostUnsaved(true);
        for (const d of [...discarders.current]) d(); // buffered drafts are dropped, never committed
        reload();
        workspace.resumeWrites();
      }
      previous = s;
      setLockState(s);
    };
    const off = current.onChange(apply);
    current.start().then((s) => { if (live) { apply(s); setLockReady(true); } }, () => { if (live) setLockReady(true); });
    // A reloaded or closed tab saves its drafts and autosaves, then says goodbye, so the next one can edit without
    // waiting for the timeout and reads what this tab saved. (If the page dies before the saves end, no goodbye is
    // posted and the other tab waits for the timeout instead.)
    const onPageHide = () => {
      void saveAllRef.current().catch(() => undefined).finally(() => current.stop());
    };
    const onPageShow = pageShowHandler(() => page.reload());
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      live = false;
      off();
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      workspace.setWriteCheck(undefined);
      current.stop();
      if (activeLock.current === current) activeLock.current = null;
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

  // Switching cards writes the previous card's pending autosave at once (§4.2), then drops idle working copies
  // from memory (every saved card but the one shown; workspace.evictIdle) ...
  const previousCard = useRef<CardId | undefined>(sel.current);
  const shownRef = useRef<CardId | undefined>(sel.current);
  shownRef.current = sel.current;
  useEffect(() => {
    const shown = sel.current;
    if (previousCard.current !== undefined && previousCard.current !== shown) {
      void workspace.flush().then(() => workspace.evictIdle(shownRef.current === undefined ? [] : [shownRef.current]), () => undefined);
    }
    previousCard.current = shown;
  }, [sel.current, workspace]);

  // ... and so does hiding the page: drafts are committed first, then written (pagehide does the same, before the
  // lock's goodbye: see the lock effect). Leaving while something isn't stored yet asks first.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void saveAll(); };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const draft = [...pendings.current].some((p) => p());
      const unsaved = [...saveStatesRef.current.values()].some((s) => s !== "saved");
      if (!draft && !unsaved) return;
      void saveAll();
      e.preventDefault();
      e.returnValue = ""; // older Chrome and Edge still need it set
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [saveAll]);

  useEffect(() => {
    if (!flushRef) return;
    // A hand-over blocks input first (rendered at once), so nothing typed meanwhile is dropped unseen; then the
    // drafts are committed (the lock's beforeHandOver writes them next).
    flushRef.current = async () => {
      flushSync(() => setHandingOver(true));
      await flushEdits();
    };
    return () => { flushRef.current = null; };
  }, [flushRef, flushEdits]);
  const takeOver = useCallback(() => activeLock.current?.takeOver(), []);
  const settled = useCallback((): Promise<LockState> => {
    const current = activeLock.current;
    if (!current) return Promise.resolve(lock === null ? "editor" : lockState);
    // check() first: a backup started right after a stall notices it and waits for the check.
    const now = current.check();
    if (now !== "checking") return Promise.resolve(now);
    return new Promise<LockState>((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error("The editing lock didn't answer; try again."));
      }, LOCK_WAIT_MS);
      const off = current.onChange((s) => {
        if (s === "checking") return;
        off();
        clearTimeout(timer);
        resolve(s);
      });
    });
  }, [lock, lockState]);

  const selection = useMemo<SelectionApi>(() => ({
    ...sel,
    selectCard: (id) => {
      flushEdits().catch(reportFlushError);
      setSel((s) => ({ ...s, current: id, path: undefined }));
    },
    setTab: (tab) => setSel((s) => ({ ...s, tab, path: undefined })),
    openField: (id, tab, path) => {
      if (id !== sel.current) flushEdits().catch(reportFlushError);
      setSel((s) => ({ current: id, tab, path, nonce: s.nonce + 1 }));
    },
    selected,
    setSelected: (ids) => setSelectedState([...ids]),
  }), [sel, selected, flushEdits, reportFlushError]);

  const value = useMemo<ContextValue>(() => ({
    workspace, lockState, lockReady, handingOver, takeOver, saveStates, generation, selection, registerFlush, flushEdits,
    flushError, reportFlushError, dismissFlushError, lostUnsaved, dismissLostUnsaved, settled,
  }), [workspace, lockState, lockReady, handingOver, takeOver, saveStates, generation, selection, registerFlush, flushEdits,
    flushError, reportFlushError, dismissFlushError, lostUnsaved, dismissLostUnsaved, settled]);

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
  /** Every editing control is disabled while true: the lock hasn't settled, another tab edits, this tab is checking
   * that no other tab took over after a stall, a hand-over is running, or the database was written by a newer
   * version of the editor (workspace.readOnly). */
  readOnly: boolean;
  /** Read-only because another tab edits (the read-only notice with Take over shows). */
  blocked: boolean;
  /** This tab stalled and is checking whether it is still the editor. */
  checking: boolean;
  takeOver(): void;
  /** True after a stall check ended read-only while this tab had unsaved edits or drafts (they were not kept). */
  lostUnsaved: boolean;
  dismissLostUnsaved(): void;
  /** Resolves with the lock's state once it is not "checking": backup and export wait for a running check. */
  settled(): Promise<LockState>;
}

export function useLock(): LockApi {
  const { workspace, lockState, lockReady, handingOver, takeOver, lostUnsaved, dismissLostUnsaved, settled } = useCtx();
  return {
    state: lockState,
    readOnly: workspace.readOnly || !lockReady || lockState !== "editor" || handingOver,
    blocked: lockReady && lockState === "read-only",
    checking: lockState === "checking",
    takeOver,
    lostUnsaved,
    dismissLostUnsaved,
    settled,
  };
}

export function useSelection(): SelectionApi {
  return useCtx().selection;
}

/** For buffered fields: register a function that commits the field's pending text now (before undo, card switch),
 * one that drops it (the tab lost the lock), and one that tells whether a draft is waiting (leaving the page asks). */
export function useFlushRegistry(): {
  register(fn: () => Promise<void> | void, discard?: () => void, pending?: () => boolean): () => void;
  flush(): Promise<void>;
  /** Show a failed commit (for callers that can't await it). */
  report(e: unknown): void;
} {
  const { registerFlush, flushEdits, reportFlushError } = useCtx();
  return useMemo(() => ({ register: registerFlush, flush: flushEdits, report: reportFlushError }), [registerFlush, flushEdits, reportFlushError]);
}

/** The last draft commit that failed where nothing awaited it (card switch, page hidden, undo key). */
export function useFlushError(): { error: string | undefined; dismiss(): void } {
  const { flushError, dismissFlushError } = useCtx();
  return { error: flushError, dismiss: dismissFlushError };
}

/**
 * workspace.edit for one card; does nothing for no ops, or when this tab may not change cards. A draft committed
 * while input is blocked for a lock check or a hand-over still applies (in memory; the check holds writes back).
 * `options.since` (workspace.reloads when the commit was queued) refuses a commit that a reload overtook.
 */
export function useEdit(id: CardId | undefined): (ops: PatchOp[], label: string, options?: { since?: number }) => Promise<void> {
  const { workspace, lockState, lockReady } = useCtx();
  const mayCommit = !workspace.readOnly && lockReady && lockState !== "read-only";
  return useCallback(async (ops, label, options) => {
    if (id === undefined || !mayCommit || ops.length === 0) return;
    await workspace.edit(id, ops, label, options);
  }, [workspace, id, mayCommit]);
}
