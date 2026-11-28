import { StrictMode, useEffect } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pointer, textChunk, writeChunks } from "@ccedit/core";
import { EditorLock, MemoryStore, Workspace, readBackup, type CardRecord, type LockChannel, type LockState } from "@ccedit/workspace";
import { App } from "../src/App.tsx";
import { BackupMenu } from "../src/backup/BackupMenu.tsx";
import { FlushErrorBanner } from "../src/banners/FlushErrorBanner.tsx";
import { LockNotice } from "../src/banners/LockNotice.tsx";
import { UNSAVED_UPDATE, UpdateBanner } from "../src/banners/UpdateBanner.tsx";
import { offerUpdate, resetPwaState } from "../src/sw/updates.ts";
import { download } from "../src/download.ts";
import { CharacterTab } from "../src/editor/CharacterTab.tsx";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { Thumbnail } from "../src/list/Thumbnail.tsx";
import {
  WorkspaceProvider, broadcastLockChannel, page, pageLock, pageShowHandler, useFlushRegistry, useLock, useSelection, useSummaries,
  useWorkspace,
} from "../src/state/WorkspaceContext.tsx";
import { RawJsonTab } from "../src/editor/RawJsonTab.tsx";
import { encode, importCard, openWorkspace, renderWithWorkspace, testLock, testNow, trackChannel, typeCode, v2Card } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

afterEach(() => vi.mocked(download).mockClear());

const NAME = pointer("data", "name");
const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameIn = (card: unknown): unknown => (card as { data: { name: unknown } }).data.name;

/** In-memory BroadcastChannel stand-ins; a message reaches every other channel in a microtask. */
function hub() {
  const open = new Set<LockChannel>();
  return (): LockChannel => {
    const ch: LockChannel = {
      onmessage: null,
      postMessage(m) {
        for (const other of open) if (other !== ch) queueMicrotask(() => other.onmessage?.({ data: structuredClone(m) }));
      },
      close() { open.delete(ch); },
    };
    open.add(ch);
    return ch;
  };
}

/** A lock whose clock and heartbeat only move when the test says so (heartbeat 100, timeout 300). */
function manualLock(channel: LockChannel, clock: { t: number }, tabId: string) {
  let beat: (() => void) | undefined;
  const lock = new EditorLock(channel, {
    heartbeatMs: 100, timeoutMs: 300, tabId, now: () => clock.t,
    setInterval: ((fn: () => void) => { beat = fn; return 1; }) as unknown as typeof globalThis.setInterval,
    clearInterval: (() => {}) as unknown as typeof globalThis.clearInterval,
  });
  /** Run the heartbeat `n` times, 100 ms apart, letting messages and React settle in between. */
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      clock.t += 100;
      await act(async () => { beat?.(); await new Promise((r) => setTimeout(r, 0)); });
    }
  };
  return { lock, tick };
}

function Probe({ name = "probe" }: { name?: string }) {
  const { state, readOnly } = useLock();
  return <p data-testid={name}>{state}:{String(readOnly)}</p>;
}

describe("a stalled editor checks instead of giving up (I1)", () => {
  test("a lone tab stalled for twice the timeout: editor → checking → editor, no reload, the edit is written, undo kept", async () => {
    const store = new MemoryStore();
    const ws = await Workspace.open({ store, autosaveMs: 20 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const reload = vi.spyOn(ws, "reload");
    const clock = { t: 1000 };
    const { lock, tick } = manualLock(hub()(), clock, "a");
    render(<WorkspaceProvider workspace={ws} lock={lock}><Probe /><LockNotice /></WorkspaceProvider>);
    await tick(4);
    expect(screen.getByTestId("probe").textContent).toBe("editor:false");
    const states: LockState[] = [];
    lock.onChange((s) => states.push(s));

    await ws.edit(id, [{ op: "replace", path: NAME, value: "Edited" }], "Rename");
    clock.t += 600; // the main thread was blocked: the next heartbeat runs 600 ms late
    await tick();
    expect(states).toEqual(["checking"]);
    expect(screen.getByTestId("probe").textContent).toBe("checking:true");
    expect(screen.getByRole("status").textContent).toMatch(/checking that no other tab took over/);
    await new Promise((r) => setTimeout(r, 60));
    await ws.flush();
    expect(nameIn((await store.getRecord(id))!.card)).toBe("Minimal"); // nothing is written while checking
    expect(ws.saveState(id)).toBe("pending");

    await tick(3);
    expect(states).toEqual(["checking", "editor"]);
    expect(screen.getByTestId("probe").textContent).toBe("editor:false");
    await waitFor(async () => expect(nameIn((await store.getRecord(id))!.card)).toBe("Edited"));
    expect(reload).not.toHaveBeenCalled();
    expect(ws.canUndo(id)).toBe(true);
    expect(nameIn((await ws.card(id))!.card)).toBe("Edited");
  });

  test("a frozen tab A wakes after B took over: A never writes its stale copy and ends read-only; B stays the editor", async () => {
    const store = new MemoryStore();
    const wsA = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(wsA, MINIMAL, "minimal.json");
    const wsB = await Workspace.open({ store });
    const clock = { t: 1000 };
    const channel = hub();
    // A's incoming messages are held while it is frozen.
    let frozen = false;
    const held: (() => void)[] = [];
    const chA = channel();
    const a = manualLock(chA, clock, "a");
    const inner = chA.onmessage!;
    chA.onmessage = (e) => (frozen ? held.push(() => inner(e)) : inner(e));
    const b = manualLock(channel(), clock, "b");
    render(<>
      <WorkspaceProvider workspace={wsA} lock={a.lock}><Probe name="a" /></WorkspaceProvider>
      <WorkspaceProvider workspace={wsB} lock={b.lock}><Probe name="b" /></WorkspaceProvider>
    </>);
    // B joined before A became editor? Make A the editor first: only A ticks.
    await a.tick(4);
    expect(screen.getByTestId("a").textContent).toBe("editor:false");
    await wsA.edit(id, [{ op: "replace", path: NAME, value: "Stale from A" }], "Rename"); // pending, never written yet
    await b.tick(1);
    expect(screen.getByTestId("b").textContent).toBe("read-only:true");

    frozen = true;
    await b.tick(5); // A's heartbeats stopped: B becomes the editor
    expect(b.lock.state).toBe("editor");
    const seenA: LockState[] = [];
    const seenB: LockState[] = [];
    a.lock.onChange((s) => seenA.push(s));
    b.lock.onChange((s) => seenB.push(s));
    await wsB.edit(id, [{ op: "replace", path: NAME, value: "From B" }], "Rename");
    await wsB.flush();

    // A wakes: its overdue autosave runs before its heartbeat or B's held messages. The write asks the lock, which
    // notices the gap and checks (B answers the check at once).
    frozen = false;
    await act(async () => { await wsA.flush(); });
    expect(nameIn((await store.getRecord(id))!.card)).toBe("From B");
    expect(seenA[0]).toBe("checking");
    await act(async () => { for (const f of held.splice(0)) f(); await new Promise((r) => setTimeout(r, 0)); });
    for (let i = 0; i < 5; i++) {
      await a.tick();
      await b.tick();
    }
    expect(seenA).toEqual(["checking", "read-only"]);
    expect(a.lock.state).toBe("read-only");
    expect(screen.getByTestId("a").textContent).toBe("read-only:true");
    expect(b.lock.state).toBe("editor");
    expect(seenB).toEqual([]);
    await act(async () => { await wsA.flush(); });
    expect(nameIn((await store.getRecord(id))!.card)).toBe("From B");
    expect(nameIn((await wsA.card(id))!.card)).toBe("From B"); // A re-read the store
  });
});

describe("the update banner's Reload while the lock is checking or the store fails (final review I1)", () => {
  afterEach(() => act(() => resetPwaState()));

  test("a tab that is checking waits for the check, then saves its pending edit before it activates", async () => {
    const store = new MemoryStore();
    const ws = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const clock = { t: 1000 };
    const { lock, tick } = manualLock(hub()(), clock, "a");
    render(<WorkspaceProvider workspace={ws} lock={lock}><Probe /><UpdateBanner /></WorkspaceProvider>);
    await tick(4);
    await ws.edit(id, [{ op: "replace", path: NAME, value: "Edited" }], "Rename");
    clock.t += 600;
    await tick(); // stalled: checking
    expect(screen.getByTestId("probe").textContent).toBe("checking:true");
    let unsavedAtActivate: number | undefined;
    const activate = vi.fn(() => { unsavedAtActivate = ws.unsaved().length; });
    act(() => offerUpdate(activate));
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(activate).not.toHaveBeenCalled(); // nothing activates while the check runs
    await tick(3); // the check ends: still the editor
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
    const savedName = nameIn((await store.getRecord(id))!.card);
    expect(unsavedAtActivate).toBe(0);
    expect(savedName).toBe("Edited");
  });

  test("when the writes fail and edits stay unsaved, Reload refuses and doesn't activate", async () => {
    class FailingStore extends MemoryStore {
      failing = false;
      override async putRecord(record: CardRecord): Promise<void> {
        if (this.failing) throw new Error("disk full");
        return super.putRecord(record);
      }
    }
    const store = new FailingStore();
    const ws = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <UpdateBanner />);
    await ws.edit(id, [{ op: "replace", path: NAME, value: "Edited" }], "Rename");
    store.failing = true;
    const activate = vi.fn();
    act(() => offerUpdate(activate));
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(new RegExp(`${UNSAVED_UPDATE.slice(0, 20)}|disk full`));
    expect(ws.unsaved().length).toBeGreaterThan(0);
    expect(activate).not.toHaveBeenCalled();
  });
});

describe("leaving or hiding the page (I2)", () => {
  const setVisibility = (v: DocumentVisibilityState) => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  afterEach(() => setVisibility("visible"));

  test("hiding the page commits the typed draft, then writes it", async () => {
    const store = new MemoryStore();
    const ws = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <CharacterTab id={id} />);
    await screen.findByRole("textbox", { name: "Description" });
    typeCode("Description", "Typed before hiding.");
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(async () => expect((await store.getRecord(id))!.card.data).toMatchObject({ description: "Typed before hiding." }));
  });

  test("pagehide commits the draft too", async () => {
    const store = new MemoryStore();
    const ws = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <CharacterTab id={id} />);
    await screen.findByRole("textbox", { name: "Description" });
    typeCode("Description", "Typed before leaving.");
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(async () => expect((await store.getRecord(id))!.card.data).toMatchObject({ description: "Typed before leaving." }));
  });

  test("beforeunload asks only while a draft or a save is pending", async () => {
    const ws = await Workspace.open({ store: new MemoryStore(), autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <CharacterTab id={id} />);
    await screen.findByRole("textbox", { name: "Description" });
    const leave = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(leave()).toBe(false);
    typeCode("Description", "Not committed yet.");
    expect(leave()).toBe(true); // a draft: it asks, and starts committing and writing it
    await waitFor(async () => expect((await ws.card(id))!.card.data).toMatchObject({ description: "Not committed yet." }));
    await waitFor(() => expect(leave()).toBe(false));
    await act(async () => { await ws.edit(id, [{ op: "replace", path: NAME, value: "Renamed" }], "Rename"); });
    await waitFor(() => expect(ws.saveState(id)).toBe("pending"));
    // Only a save is pending now. (Each prompt also starts writing it, so hold the write back to look twice.)
    ws.pauseWrites();
    expect(leave()).toBe(true);
    ws.resumeWrites();
    await act(async () => { await ws.flush(); });
    expect(leave()).toBe(false);
  });
});

describe("back/forward cache (I3)", () => {
  test("pageShowHandler reloads only a page restored from the cache", () => {
    const reload = vi.fn();
    const handler = pageShowHandler(reload);
    handler({ persisted: false });
    expect(reload).not.toHaveBeenCalled();
    handler({ persisted: true });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("the provider wires it: a pageshow from the cache reloads the page", async () => {
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const ws = await openWorkspace();
    await renderWithWorkspace(ws, <p>app</p>);
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
    expect(reload).not.toHaveBeenCalled();
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(reload).toHaveBeenCalledTimes(1);
    reload.mockRestore();
  });
});

describe("a read-only tab exports and backs up what is stored (I4)", () => {
  async function twoTabs() {
    const store = new MemoryStore();
    const wsA = await Workspace.open({ store });
    const id = await importCard(wsA, MINIMAL, "minimal.json");
    const wsB = await Workspace.open({ store });
    const name = `ccedit-lock-ro-${Math.random()}`;
    const editor = testLock(name);
    await editor.start();
    const mine = testLock(name);
    /** Once B is read-only: B views the card (it holds a working copy), then A edits and saves it. */
    const editInA = async () => {
      await waitFor(() => expect(mine.state).toBe("read-only"));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20)); // the read-only reload has run
        await wsB.card(id);
        await wsA.edit(id, [{ op: "replace", path: NAME, value: "Edited in A" }], "Rename");
        await wsA.flush();
      });
      expect(nameIn((await wsB.card(id))!.card)).toBe("Minimal"); // B's copy is stale
    };
    return { wsB, id, mine, editInA };
  }

  test("Back up", async () => {
    const user = userEvent.setup();
    const { wsB, mine, editInA } = await twoTabs();
    render(<WorkspaceProvider workspace={wsB} lock={mine}><BackupMenu /></WorkspaceProvider>);
    await editInA();
    await user.click(await screen.findByRole("button", { name: "Back up workspace" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const backup = readBackup(vi.mocked(download).mock.calls[0]![1]);
    const card = backup.cards[0]!;
    expect(card.ok && nameIn(card.card.record.card)).toBe("Edited in A");
  });

  test("Export", async () => {
    const user = userEvent.setup();
    const { wsB, id, mine, editInA } = await twoTabs();
    render(<WorkspaceProvider workspace={wsB} lock={mine}><ExportDialog ids={[id]} open onOpenChange={() => {}} /></WorkspaceProvider>);
    await editInA();
    await user.click(await screen.findByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const bytes = vi.mocked(download).mock.calls[0]![1];
    expect(nameIn(JSON.parse(new TextDecoder().decode(bytes)))).toBe("Edited in A");
  });
});

describe("thumbnails (I6)", () => {
  test("read the picture alone, once per card and picture, not on every edit", async () => {
    const created = vi.fn(() => "blob:thumb");
    vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: created, revokeObjectURL: vi.fn() }));
    const ws = await openWorkspace();
    const r = await ws.importFiles([{ name: "k.png", bytes: pngCard(v2Card()) }]);
    const id = r.imported[0]!;
    const image = vi.spyOn(ws, "image");
    const binaries = vi.spyOn(ws, "binaries");
    const summary = (await ws.summaries())[0]!;
    expect(summary.hasImage).toBe(true);
    const { rerender } = render(<WorkspaceProvider workspace={ws} lock={null}><Thumbnail summary={summary} /></WorkspaceProvider>);
    await waitFor(() => expect(document.querySelector("img.thumb")).not.toBeNull());
    rerender(<WorkspaceProvider workspace={ws} lock={null}><Thumbnail summary={{ ...summary, updatedAt: "2030-01-01T00:00:00.000Z", name: "New" }} /></WorkspaceProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(image).toHaveBeenCalledTimes(1);
    expect(image).toHaveBeenCalledWith(id);
    expect(binaries).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("thumbnails follow the image revision", () => {
  test("reset and restore-replace show the new picture; plain edits don't reload it", async () => {
    let n = 0;
    vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: vi.fn(() => `blob:thumb-${++n}`), revokeObjectURL: vi.fn() }));
    try {
      const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => "card-1" });
      await ws.importFiles([{ name: "k.png", bytes: pngCard(v2Card()) }]);
      const { bytes: backup } = await ws.backup();
      const image = vi.spyOn(ws, "image");
      function List() {
        const list = useSummaries() ?? [];
        return <>{list.map((s) => <Thumbnail key={s.id} summary={s} />)}</>;
      }
      render(<WorkspaceProvider workspace={ws} lock={null}><List /></WorkspaceProvider>);
      const src = () => document.querySelector("img.thumb")?.getAttribute("src");
      await waitFor(() => expect(src()).toBe("blob:thumb-1"));
      await act(async () => {
        await ws.edit("card-1", [{ op: "replace", path: NAME, value: "Typed" }], "Rename");
        await ws.flush();
      });
      await new Promise((r) => setTimeout(r, 20));
      expect(image).toHaveBeenCalledTimes(1);
      await act(async () => { await ws.reset("card-1"); });
      await waitFor(() => expect(src()).toBe("blob:thumb-2"));
      await act(async () => { await ws.restore(backup, async () => "replace"); });
      await waitFor(() => expect(src()).toBe("blob:thumb-3"));
      expect(image).toHaveBeenCalledTimes(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("leaving with an open Edit raw draft", () => {
  test("a changed raw draft counts as unsaved; an unchanged one doesn't", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <RawJsonTab id={id} />);
    const leave = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    await user.click(await screen.findByRole("button", { name: "Edit raw" }));
    await screen.findByRole("textbox", { name: "Card JSON (editing)" });
    expect(leave()).toBe(false);
    typeCode("Card JSON (editing)", "{}");
    await waitFor(() => expect(leave()).toBe(true));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(leave()).toBe(false));
  });
});

describe("hand-over blocks input first (M1)", () => {
  test("when the hand-over starts, the fields are read-only before any draft is committed", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const name = `ccedit-lock-ho-${Math.random()}`;
    const flushRef: { current: (() => Promise<void>) | null } = { current: null };
    const mine = pageLock(ws, flushRef, trackChannel(broadcastLockChannel(name)), { heartbeatMs: 20, timeoutMs: 500, now: testNow });
    const seen: (string | null)[] = [];
    function Spy() {
      const { register } = useFlushRegistry();
      // Runs inside the hand-over's commit of the drafts: what does the page show at that moment?
      useEffect(() => register(() => { seen.push(screen.getByTestId("probe").textContent); }), [register]);
      return null;
    }
    render(<WorkspaceProvider workspace={ws} lock={mine} flushRef={flushRef}><Probe /><Spy /><CharacterTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await screen.findByRole("textbox", { name: "Description" });
    typeCode("Description", "Typed as the other tab takes over.");
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    expect(seen).toEqual(["editor:true"]);
    expect((await ws.card(id))!.card.data).toMatchObject({ description: "Typed as the other tab takes over." });
  });
});

describe("narrow layout (M4)", () => {
  test("picking a card shows the Editor tab", async () => {
    window.matchMedia = vi.fn((q: string) => ({
      matches: q === "(max-width: 899px)", media: q, onchange: null,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    try {
      const user = userEvent.setup();
      const ws = await openWorkspace();
      await importCard(ws, v2Card());
      render(<App workspace={ws} lock={null} />);
      const list = await screen.findByRole("list", { name: "Cards" });
      expect(screen.getByRole("tab", { name: "List" }).getAttribute("aria-selected")).toBe("true");
      await user.click(await within(list).findByText("Aria"));
      await waitFor(() => expect(screen.getByRole("tab", { name: "Editor" }).getAttribute("aria-selected")).toBe("true"));
      expect(await screen.findByRole("textbox", { name: "Name" })).toBeTruthy();
    } finally {
      // @ts-expect-error jsdom has no matchMedia; remove the stub again
      delete window.matchMedia;
    }
  });
});

describe("a failed draft commit is shown (M5)", () => {
  test("switching cards with a draft that can't be committed shows an alert instead of an unhandled rejection", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    function Failing() {
      const { register } = useFlushRegistry();
      const selection = useSelection();
      useWorkspace();
      useEffect(() => register(() => Promise.reject(new Error("disk on fire"))), [register]);
      return <button type="button" onClick={() => selection.selectCard("other")}>Switch</button>;
    }
    render(<WorkspaceProvider workspace={ws} lock={null}><Failing /><FlushErrorBanner /></WorkspaceProvider>);
    await user.click(screen.getByRole("button", { name: "Switch" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't be committed: disk on fire/);
    await user.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("StrictMode (M6)", () => {
  test("two tabs of the app in development StrictMode still settle on one editor", async () => {
    const a = await Workspace.open({ store: new MemoryStore() });
    const b = await Workspace.open({ store: new MemoryStore() });
    render(<StrictMode><App workspace={a} /></StrictMode>);
    const first = await screen.findAllByRole("button", { name: "Import" });
    await waitFor(() => expect(first[0]!.hasAttribute("disabled")).toBe(false), { timeout: 8000 });
    render(<StrictMode><App workspace={b} /></StrictMode>);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Take over" })).toHaveLength(1), { timeout: 8000 });
    const imports = screen.getAllByRole<HTMLButtonElement>("button", { name: "Import" });
    expect(imports.map((i) => i.disabled)).toEqual([false, true]);
  }, 20_000);
});

/** A 1×1 RGBA PNG carrying `card` in a "chara" tEXt chunk (IDAT as a stored zlib block). */
function pngCard(card: unknown): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const raw = [0, 255, 0, 0, 255];
  let s1 = 1;
  let s2 = 0;
  for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
  return writeChunks([
    { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
    { type: "IDAT", data: idat },
    textChunk("chara", encode(card).toBase64()),
    { type: "IEND", data: new Uint8Array() },
  ]);
}
