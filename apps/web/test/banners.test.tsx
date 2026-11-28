import { afterEach, describe, expect, test, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { MemoryStore, Workspace, type CardId } from "@ccedit/workspace";
import { App } from "../src/App.tsx";
import { NEWER_BANNER } from "../src/banners/StorageBanner.tsx";
import { ErrorBoundary } from "../src/ErrorBoundary.tsx";
import { Columns } from "../src/layout/Columns.tsx";
import { WorkspaceProvider, broadcastLockChannel, pageLock, useFlushRegistry } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, testLock, testNow, trackChannel, v2Card } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

describe("single editing tab", () => {
  test("a second tab opens read-only with a notice; Take over moves the editor role", async () => {
    const user = userEvent.setup();
    const channelName = `ccedit-lock-two-tabs-${Math.random()}`;
    const first = render(<App workspace={await openWorkspace()} lock={testLock(channelName)} />);
    const one = within(first.container);
    await waitFor(() => expect(one.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));

    const second = render(<App workspace={await openWorkspace()} lock={testLock(channelName)} />);
    const two = within(second.container);
    await two.findByText("The editor is open in another tab. This tab is read-only.");
    expect(two.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);

    await user.click(two.getByRole("button", { name: "Take over" }));
    await waitFor(() => expect(two.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
    await one.findByText("The editor is open in another tab. This tab is read-only.");
    expect(one.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);
  });
});

function Thrower(): never {
  throw new Error("boom");
}

describe("error boundary", () => {
  test("a panel that throws shows its own message with Back up workspace", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const created = vi.fn((_: Blob) => "blob:backup");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    const user = userEvent.setup();
    render(
      <WorkspaceProvider workspace={await openWorkspace()} lock={testLock()}>
        <ErrorBoundary name="test"><Thrower /></ErrorBoundary>
        <p>still here</p>
      </WorkspaceProvider>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The test panel stopped working: boom");
    expect(screen.getByText("still here")).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Back up workspace" }));
    await waitFor(() => expect(names).toHaveLength(1));
    expect(names[0]).toMatch(/^ccedit-backup-.*\.zip$/);
    expect(created.mock.calls[0]![0].type).toBe("application/zip");
  });
});

describe("columns", () => {
  test("below 900 px the columns become List / Editor / Review tabs", async () => {
    window.matchMedia = vi.fn((q: string) => ({
      matches: q === "(max-width: 899px)", media: q, onchange: null,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    const user = userEvent.setup();
    render(<Columns list={<p>the list</p>} editor={<p>the editor</p>} review={<p>the review</p>} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["List", "Editor", "Review"]);
    expect(screen.getByText("the list")).toBeTruthy();
    expect(screen.queryByText("the editor")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Editor" }));
    expect(screen.getByText("the editor")).toBeTruthy();
    // @ts-expect-error jsdom has no matchMedia; remove the stub again
    delete window.matchMedia;
  });

  test("at 900 px and wider all three columns show", () => {
    render(<Columns list={<p>the list</p>} editor={<p>the editor</p>} review={<p>the review</p>} />);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "Editor" }).textContent).toBe("the editor");
  });
});

class NewerStore extends MemoryStore {
  override readonly readOnly = true;
}

describe("newer database", () => {
  test("a workspace saved by a newer version opens read-only with a notice", async () => {
    render(<App workspace={await Workspace.open({ store: new NewerStore() })} lock={null} />);
    expect((await screen.findByText(NEWER_BANNER)).textContent).toBe(NEWER_BANNER);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);
  });
});

describe("read-only tabs and failures", () => {
  test("a read-only tab shows a notice for pasted JSON and cannot remove cards", async () => {
    const store = new NewerStore();
    const workspace = await Workspace.open({ store });
    const user = userEvent.setup();
    render(<App workspace={workspace} lock={null} />);
    await screen.findByText(NEWER_BANNER);
    await user.click(document.body);
    await user.paste(JSON.stringify(v2Card()));
    const problems = await screen.findByRole("list", { name: "Import problems" });
    expect(problems.textContent).toContain("pasted.json couldn't be imported: this tab is read-only");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Remove…" }).disabled).toBe(true);
  });

  test("losing the lock closes an open Remove dialog and keeps the cards", async () => {
    const workspace = await openWorkspace();
    await importCard(workspace, v2Card());
    const name = `ccedit-lock-remove-${Math.random()}`;
    const user = userEvent.setup();
    render(<App workspace={workspace} lock={testLock(name)} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
    await user.click(await screen.findByRole("checkbox", { name: "Select Aria" }));
    await user.click(screen.getByRole("button", { name: "Remove…" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("deletes each card and its kept original from this browser's workspace");
    const rival = testLock(name);
    await rival.start();
    rival.takeOver();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Aria"]);
    // Taking the role back does not reopen the dialog by itself.
    await user.click(await screen.findByRole("button", { name: "Take over" }));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a failed removal shows an error naming the cards", async () => {
    const workspace = await openWorkspace();
    await importCard(workspace, v2Card());
    vi.spyOn(workspace, "remove").mockRejectedValue(new Error("disk full"));
    const user = userEvent.setup();
    render(<App workspace={workspace} lock={testLock()} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
    await user.click(await screen.findByRole("checkbox", { name: "Select Aria" }));
    await user.click(screen.getByRole("button", { name: "Remove…" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't remove Aria: disk full");
  });
});

describe("losing the lock", () => {
  test("going read-only drops a pending edit unwritten and shows the stored card", async () => {
    const store = new MemoryStore();
    const workspace = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(workspace, v2Card());
    const name = `ccedit-lock-lose-${Math.random()}`;
    const user = userEvent.setup();
    const first = render(<App workspace={workspace} lock={testLock(name)} />);
    const one = within(first.container);
    await waitFor(() => expect(one.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
    await workspace.flush();
    await workspace.edit(id, [{ op: "add", path: "/data/name", value: "Pending" }], "Rename");
    expect(((await workspace.card(id))!.card as { data: { name: string } }).data.name).toBe("Pending");
    const second = render(<App workspace={await openWorkspace()} lock={testLock(name)} />);
    await within(second.container).findByText("The editor is open in another tab. This tab is read-only.");
    await user.click(within(second.container).getByRole("button", { name: "Take over" }));
    await one.findByText("The editor is open in another tab. This tab is read-only.");
    expect(one.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);
    await waitFor(async () => expect(((await workspace.card(id))!.card as { data: { name: string } }).data.name).toBe("Aria"));
    expect(((await store.getRecord(id))!.card as { data: { name: string } }).data.name).toBe("Aria");
  });

  test("buffered drafts are dropped, not committed, when the lock is lost", async () => {
    const commit = vi.fn();
    const discard = vi.fn();
    function Probe() {
      const { register } = useFlushRegistry();
      useEffect(() => register(commit, discard), [register]);
      return null;
    }
    const name = `ccedit-lock-drafts-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={await openWorkspace()} lock={mine}><Probe /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(discard).toHaveBeenCalled());
    expect(commit).not.toHaveBeenCalled();
  });

  /** A page lock (as App builds it) over a unique channel, a provider around a probe field, and a rival lock. */
  async function handOverSetup(register: (workspace: Workspace, id: CardId) => { commit: () => Promise<void>; discard: () => void }) {
    const store = new MemoryStore();
    const workspace = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(workspace, v2Card());
    const flushRef: { current: (() => Promise<void>) | null } = { current: null };
    const name = `ccedit-lock-handover-${Math.random()}`;
    const channel = trackChannel(broadcastLockChannel(name));
    const mine = pageLock(workspace, flushRef, channel, { heartbeatMs: 20, timeoutMs: 500, now: testNow });
    const { commit, discard } = register(workspace, id);
    function Probe() {
      const { register: reg } = useFlushRegistry();
      useEffect(() => reg(commit, discard), [reg]);
      return null;
    }
    render(<WorkspaceProvider workspace={workspace} lock={mine} flushRef={flushRef}><Probe /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    const other = testLock(name);
    await other.start();
    const stored = async () => ((await store.getRecord(id))!.card as { data: { name: string } }).data.name;
    return { workspace, id, other, stored };
  }

  test("on a hand-over, a pending edit is written before the other tab becomes the editor", async () => {
    const { workspace, id, other, stored } = await handOverSetup(() => ({ commit: async () => undefined, discard: () => undefined }));
    await workspace.edit(id, [{ op: "add", path: "/data/name", value: "Pending" }], "Rename");
    expect(await stored()).toBe("Aria");
    other.takeOver();
    await waitFor(() => expect(other.state).toBe("editor"));
    expect(await stored()).toBe("Pending");
  });

  test("on a hand-over, a buffered draft is committed (and written) before it is discarded", async () => {
    const order: string[] = [];
    const { other, stored } = await handOverSetup((workspace, cardId) => ({
      commit: async () => { order.push("commit"); await workspace.edit(cardId, [{ op: "add", path: "/data/name", value: "Draft" }], "Rename"); },
      discard: () => { order.push("discard"); },
    }));
    expect(await stored()).toBe("Aria");
    other.takeOver();
    await waitFor(() => expect(other.state).toBe("editor"));
    expect(await stored()).toBe("Draft");
    await waitFor(() => expect(order).toContain("discard"));
    expect(order).toEqual(["commit", "discard"]);
  });
});
