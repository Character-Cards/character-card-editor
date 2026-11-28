import { afterEach, describe, expect, test, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pointer } from "@ccedit/core";
import { EditorLock, MemoryStore, Workspace, type CardRecord, type LockChannel } from "@ccedit/workspace";
import { BackupMenu } from "../src/backup/BackupMenu.tsx";
import { LockNotice, LOST_UNSAVED } from "../src/banners/LockNotice.tsx";
import { MEMORY_BANNER, StorageBanner } from "../src/banners/StorageBanner.tsx";
import { download } from "../src/download.ts";
import { CharacterTab } from "../src/editor/CharacterTab.tsx";
import { OriginalTab } from "../src/editor/OriginalTab.tsx";
import { RawJsonTab } from "../src/editor/RawJsonTab.tsx";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { WorkspaceProvider, broadcastLockChannel, useCard, useSelection } from "../src/state/WorkspaceContext.tsx";
import { codeView, encode, importCard, openWorkspace, renderWithWorkspace, testLock, testNow, trackChannel, typeCode } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

afterEach(() => vi.mocked(download).mockClear());

const NAME = pointer("data", "name");
const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameIn = (card: unknown): unknown => (card as { data: { name: unknown } }).data.name;
const zipFile = (bytes: Uint8Array) => new File([bytes.slice()], "backup.zip", { type: "application/zip" });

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
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      clock.t += 100;
      await act(async () => { beat?.(); await new Promise((r) => setTimeout(r, 0)); });
    }
  };
  return { lock, tick };
}

/** Render `ui` in a tab that is read-only because another tab (a real lock on the same channel) is the editor. */
async function renderReadOnly(workspace: Workspace, ui: React.ReactNode) {
  const name = `ccedit-lock-ro-${Math.random()}`;
  const editor = testLock(name);
  await editor.start();
  const mine = testLock(name);
  const result = render(<WorkspaceProvider workspace={workspace} lock={mine}>{ui}</WorkspaceProvider>);
  await waitFor(() => expect(mine.state).toBe("read-only"));
  return { ...result, mine, editor };
}

describe("the memory banner says why (openStore's fallback)", () => {
  test("a failed migration is named, with the browser's message", async () => {
    const store = new MemoryStore({ fallback: { reason: "migration-failed", detail: "bad record" } });
    const ws = await Workspace.open({ store });
    render(<WorkspaceProvider workspace={ws} lock={null}><StorageBanner /></WorkspaceProvider>);
    const banner = screen.getByText(MEMORY_BANNER).closest(".banner")!;
    expect(banner.textContent).toContain("Why: the editor's database couldn't be upgraded to this version; it was left as it was (bad record).");
  });

  test("no IndexedDB", async () => {
    const ws = await Workspace.open({ store: new MemoryStore({ fallback: { reason: "no-indexeddb", detail: "none" } }) });
    render(<WorkspaceProvider workspace={ws} lock={null}><StorageBanner /></WorkspaceProvider>);
    expect(screen.getByText("Why: this browser offers no IndexedDB storage here.")).toBeTruthy();
  });
});

describe("read-only acceptance: Original and Raw JSON", () => {
  test("Original: Reset and Re-upgrade are disabled, Download original still works", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderReadOnly(ws, <OriginalTab id={id} />);
    await screen.findByText("minimal.json");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Reset…" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Re-upgrade" }).disabled).toBe(true);
    const downloadButton = screen.getByRole<HTMLButtonElement>("button", { name: "Download original" });
    expect(downloadButton.disabled).toBe(false);
    await user.click(downloadButton);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.json");
    expect(Array.from(bytes)).toEqual(Array.from(encode(MINIMAL)));
  });

  test("Raw JSON: Edit raw is disabled and the view can't be typed into", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderReadOnly(ws, <RawJsonTab id={id} />);
    await screen.findByRole("textbox", { name: "Card JSON" });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit raw" }).disabled).toBe(true);
    expect(codeView("Card JSON").state.readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  test("Raw JSON: an open draft is dropped when another tab takes over; nothing is applied", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const name = `ccedit-lock-raw-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={ws} lock={mine}><RawJsonTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await user.click(await screen.findByRole("button", { name: "Edit raw" }));
    typeCode("Card JSON (editing)", JSON.stringify({ ...MINIMAL, data: { ...MINIMAL.data, name: "Draft" } }));
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit raw" }).disabled).toBe(true));
    expect(screen.queryByRole("textbox", { name: "Card JSON (editing)" })).toBeNull();
    expect(nameIn((await ws.card(id))!.card)).toBe("Minimal");
  });
});

describe("restore against the editing lock", () => {
  test("an open conflict question closes when another tab takes over; the restore then stops", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const first = await importCard(ws, MINIMAL, "minimal.json");
    await importCard(ws, { ...MINIMAL, data: { ...MINIMAL.data, name: "Second" } }, "second.json");
    const backup = await ws.backup();
    await ws.edit(first, [{ op: "replace", path: NAME, value: "Mine" }], "Rename");
    await ws.flush();
    const name = `ccedit-lock-restore-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={ws} lock={mine}><BackupMenu /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    await screen.findByRole("dialog", { name: "This card is already here" });

    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Restore stopped: This tab is no longer the editor: another tab took over editing. The restore stopped after 0 of 2 cards; restore the rest in the tab that edits now.",
    );
    expect(screen.queryByRole("dialog")).toBeNull(); // the second card was never asked about
    const stored = (await ws.summaries()).map((s) => s.name).sort();
    expect(stored).toEqual(["Mine", "Second"]);
  });
});

describe("a stall check that ends read-only", () => {
  async function frozenThenTakenOver(withEdit: boolean) {
    const store = new MemoryStore();
    const wsA = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(wsA, MINIMAL, "minimal.json");
    const wsB = await Workspace.open({ store });
    const clock = { t: 1000 };
    const channel = hub();
    let frozen = false;
    const held: (() => void)[] = [];
    const chA = channel();
    const a = manualLock(chA, clock, "a");
    const inner = chA.onmessage!;
    chA.onmessage = (e) => (frozen ? held.push(() => inner(e)) : inner(e));
    const b = manualLock(channel(), clock, "b");
    render(<WorkspaceProvider workspace={wsA} lock={a.lock}><LockNotice /></WorkspaceProvider>);
    render(<WorkspaceProvider workspace={wsB} lock={b.lock}><p>tab b</p></WorkspaceProvider>);
    await a.tick(4);
    if (withEdit) await wsA.edit(id, [{ op: "replace", path: NAME, value: "Unsaved in A" }], "Rename");
    await b.tick(1);
    frozen = true;
    await b.tick(5);
    expect(b.lock.state).toBe("editor");
    const seenA: string[] = [];
    a.lock.onChange((s) => seenA.push(s));
    frozen = false;
    await act(async () => { await wsA.flush(); }); // an overdue write asks the lock: it notices the stall and checks
    await act(async () => { for (const f of held.splice(0)) f(); await new Promise((r) => setTimeout(r, 0)); });
    for (let i = 0; i < 5; i++) {
      await a.tick();
      await b.tick();
    }
    expect(seenA).toEqual(["checking", "read-only"]);
    return { store, id };
  }

  test("with unsaved edits it says they were not kept", async () => {
    const user = userEvent.setup();
    const { store, id } = await frozenThenTakenOver(true);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(LOST_UNSAVED);
    expect(nameIn((await store.getRecord(id))!.card)).toBe("Minimal");
    await user.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("with nothing unsaved it says nothing more than the read-only notice", async () => {
    await frozenThenTakenOver(false);
    expect(screen.getByText("The editor is open in another tab. This tab is read-only.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("pagehide saves before the lock's goodbye", () => {
  test("the typed draft is stored before bye is posted", async () => {
    const log: string[] = [];
    class LoggingStore extends MemoryStore {
      override async putRecord(record: CardRecord): Promise<void> {
        await super.putRecord(record);
        log.push(`stored ${String(nameIn(record.card))}: ${String((record.card.data as { description?: unknown }).description)}`);
      }
    }
    const ws = await Workspace.open({ store: new LoggingStore(), autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const real = trackChannel(broadcastLockChannel(`ccedit-lock-bye-${Math.random()}`));
    const channel: LockChannel = {
      get onmessage() { return real.onmessage; },
      set onmessage(f) { real.onmessage = f; },
      postMessage: (m) => {
        if ((m as { type?: string }).type === "bye") log.push("bye");
        real.postMessage(m);
      },
      close: () => real.close(),
    };
    const lock = new EditorLock(channel, { heartbeatMs: 20, timeoutMs: 500, now: testNow });
    render(<WorkspaceProvider workspace={ws} lock={lock}><CharacterTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(lock.state).toBe("editor"));
    await screen.findByRole("textbox", { name: "Description" });
    typeCode("Description", "Typed before leaving.");
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(log).toContain("bye"));
    expect(log).toEqual(["stored Minimal: Typed before leaving.", "bye"]);
  });
});

describe("backup and export wait while the lock is checking", () => {
  async function stalledTab(ui: (id: string) => React.ReactNode) {
    const ws = await Workspace.open({ store: new MemoryStore() });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const clock = { t: 1000 };
    const { lock, tick } = manualLock(hub()(), clock, "a");
    render(<WorkspaceProvider workspace={ws} lock={lock}>{ui(id)}</WorkspaceProvider>);
    await tick(4);
    expect(lock.state).toBe("editor");
    clock.t += 600; // the tab was busy: its timer is late
    return { lock, tick };
  }

  test("Back up starts only after the check ends", async () => {
    const user = userEvent.setup();
    const { lock, tick } = await stalledTab(() => <BackupMenu />);
    await user.click(screen.getByRole("button", { name: "Back up workspace" }));
    expect(lock.state).toBe("checking");
    await new Promise((r) => setTimeout(r, 30));
    expect(download).not.toHaveBeenCalled();
    await tick(3);
    expect(lock.state).toBe("editor");
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });

  test("Export starts only after the check ends", async () => {
    const user = userEvent.setup();
    const { lock, tick } = await stalledTab((id) => <ExportDialog ids={[id]} open onOpenChange={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Export" }));
    expect(lock.state).toBe("checking");
    await new Promise((r) => setTimeout(r, 30));
    expect(download).not.toHaveBeenCalled();
    await tick(3);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });
});

describe("switching cards evicts idle working copies", () => {
  test("the card left behind leaves memory once saved; the shown one stays", async () => {
    const user = userEvent.setup();
    const ws = await Workspace.open({ store: new MemoryStore(), autosaveMs: 20 });
    const a = await importCard(ws, MINIMAL, "a.json");
    const b = await importCard(ws, { ...MINIMAL, data: { ...MINIMAL.data, name: "Other" } }, "b.json");
    function Shown() {
      const selection = useSelection();
      const record = useCard(selection.current);
      return (
        <>
          <button type="button" onClick={() => selection.selectCard(a)}>A</button>
          <button type="button" onClick={() => selection.selectCard(b)}>B</button>
          <p data-testid="shown">{record ? String(nameIn(record.card)) : "-"}</p>
        </>
      );
    }
    await renderWithWorkspace(ws, <Shown />);
    await user.click(screen.getByRole("button", { name: "A" }));
    await waitFor(() => expect(screen.getByTestId("shown").textContent).toBe("Minimal"));
    await act(async () => { await ws.edit(a, [{ op: "replace", path: NAME, value: "Edited A" }], "Rename"); });
    await user.click(screen.getByRole("button", { name: "B" }));
    await waitFor(() => expect(screen.getByTestId("shown").textContent).toBe("Other"));
    await waitFor(() => expect(ws.openCount).toBe(1));
    expect(ws.canUndo(a)).toBe(true);
    await user.click(screen.getByRole("button", { name: "A" }));
    await waitFor(() => expect(screen.getByTestId("shown").textContent).toBe("Edited A"));
  });
});
