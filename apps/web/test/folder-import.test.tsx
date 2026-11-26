import { afterEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { writeChunks } from "@ccedit/core";
import { ImportZone } from "../src/list/ImportZone.tsx";
import { WorkspaceProvider } from "../src/state/WorkspaceContext.tsx";
import { encode, openWorkspace, renderReadOnly, renderWithWorkspace, testLock, v1Card, v2Card } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

/** A File as a webkitdirectory input gives it: webkitRelativePath is the path under (and including) the picked folder. */
function picked(path: string, content: Uint8Array | string = "x"): File {
  const file = new File([content as BlobPart], path.slice(path.lastIndexOf("/") + 1));
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}
const card = (path: string, name: string) => picked(path, encode(v1Card(name)));
const folderInput = () => screen.getByTestId("import-folder-input") as HTMLInputElement;
const summary = () => screen.findByText(/^(Cancelled after \d+ of \d+ files\. )?Imported \d+ cards?;/);

async function setup() {
  const workspace = await openWorkspace();
  await renderWithWorkspace(workspace, <ImportZone />);
  return { workspace, user: userEvent.setup() };
}

/** A valid PNG with no card in it (artwork, a SillyTavern sprite). */
const plainPng = (): Uint8Array => writeChunks([
  { type: "IHDR", data: new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]) },
  { type: "IEND", data: new Uint8Array() },
]);

describe("pictures with no card", () => {
  test("a folder import counts them as skipped, without a notice each; real failures are still listed", async () => {
    const { workspace, user } = await setup();
    await user.upload(folderInput(), [
      card("characters/Seraphina.json", "Seraphina"),
      picked("characters/Seraphina/joy.png", plainPng()),
      picked("characters/Seraphina/realization.png", plainPng()),
      picked("characters/broken.json", "{ not json"),
    ]);
    expect((await summary()).textContent)
      .toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped; 2 pictures with no card skipped");
    expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Seraphina"]);
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(problems.textContent).not.toMatch(/joy\.png|realization\.png|holds no card/);
    // Logged once per folder, so how often sprite folders turn up stays visible.
    const folder = within(problems).getByText("characters/Seraphina").closest("li")!;
    expect(folder.textContent).toMatch(/characters\/Seraphina: 2 pictures with no card, skipped \(artwork, or SillyTavern expression sprites\)/);
    expect(within(problems).getAllByText(/pictures? with no card, skipped/)).toHaveLength(1);
    expect(within(problems).getByText("characters/broken.json").closest("li")!.textContent).toMatch(/couldn't be imported/);
  });
  test("three loose pictures with no card are logged under the picked files", async () => {
    const { user } = await setup();
    await user.upload(screen.getByTestId("import-input"), ["a.png", "b.png", "c.png"].map((n) => new File([plainPng() as BlobPart], n, { type: "image/png" })));
    expect((await summary()).textContent).toBe("Imported 0 cards; 0 already in the workspace; 0 failed; 3 pictures with no card skipped");
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(problems.textContent).toMatch(/The picked files: 3 pictures with no card, skipped/);
  });
  test("one picture imported on its own still says it holds no card", async () => {
    const { user } = await setup();
    await user.upload(screen.getByTestId("import-input"), [new File([plainPng() as BlobPart], "joy.png", { type: "image/png" })]);
    const problems = await screen.findByRole("list", { name: "Import problems" });
    expect(within(problems).getByText("joy.png").closest("li")!.textContent).toMatch(/The picture holds no card/);
  });
});

describe("Import folder…", () => {
  test("is a read-only directory input beside Import", async () => {
    await setup();
    const input = folderInput();
    expect(input.type).toBe("file");
    expect(input.hasAttribute("webkitdirectory")).toBe(true);
    expect(input.multiple).toBe(true);
    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", false);
  });

  test("imports the cards, skips and lists the rest, and sums it up", async () => {
    const { workspace, user } = await setup();
    await workspace.importFiles([{ name: "old.json", bytes: encode(v1Card("Dup")) }]);
    await user.upload(folderInput(), [
      card("lib/b.json", "Bee"),
      card("lib/sub/a.json", "Ay"),
      picked("lib/dup.json", encode(v1Card("Dup"))),
      picked("lib/broken.json", "{ not json"),
      picked("lib/.DS_Store"),
      picked("lib/readme.txt"),
      picked("lib/Aria.v4/ccedit-folder.json", "{}"),
      picked("lib/Aria.v4/card.json", "{}"),
    ]);
    expect((await summary()).textContent).toBe("Imported 2 cards; 1 already in the workspace; 1 failed; 4 other files skipped");
    const names = (await workspace.summaries()).map((s) => s.name).sort();
    expect(names).toEqual(["Ay", "Bee", "Dup"]);
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(within(problems).getByText(/a card folder — pack it with/).closest("li")!.textContent).toMatch(/lib\/Aria\.v4: a card folder — pack it with ccedit pack/);
    expect(within(problems).getByText("lib/broken.json").closest("li")!.textContent).toMatch(/couldn't be imported/);
    expect(within(problems).queryByText(/lib\/dup\.json/)).toBeNull();
    expect(within(problems).queryByText(/is already in the workspace/)).toBeNull();
    expect(folderInput().value).toBe("");
  });

  test("reads and imports in batches of 20, in path order, with a progress line; Cancel stops before the next batch", async () => {
    const { workspace, user } = await setup();
    const files = Array.from({ length: 45 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`));
    const real = workspace.importFiles.bind(workspace);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => {
      await gate;
      return real(batch);
    });
    await user.upload(folderInput(), [...files].reverse());
    expect((await screen.findByText("Importing 20 of 45…")).getAttribute("role")).toBe("status");
    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => release());
    expect((await summary()).textContent).toBe("Cancelled after 20 of 45 files. Imported 20 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0].map((f) => f.name)).toEqual(files.slice(0, 20).map((f) => f.name));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  test("without Cancel every batch runs: 20, 20 and 5", async () => {
    const { workspace, user } = await setup();
    const spy = vi.spyOn(workspace, "importFiles");
    await user.upload(folderInput(), Array.from({ length: 45 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`)));
    expect((await summary()).textContent).toBe("Imported 45 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy.mock.calls.map((c) => c[0].length)).toEqual([20, 20, 5]);
  });

  test("a file that can't be read fails with its reason and the import goes on", async () => {
    const { user } = await setup();
    const bad = card("lib/bad.json", "Bad");
    Object.defineProperty(bad, "arrayBuffer", { value: () => Promise.reject(new Error("the disk went away")) });
    await user.upload(folderInput(), [bad, card("lib/good.json", "Good")]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped");
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(within(problems).getByText("lib/bad.json").closest("li")!.textContent).toMatch(/couldn't be imported: it couldn't be read: the disk went away/);
  });

  test("when the cards may not fit in storage, a dialog asks first: Stop imports nothing", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    const spy = vi.spyOn(workspace, "importFiles");
    await user.upload(folderInput(), [card("lib/a.json", "Ay"), card("lib/b.json", "Bee")]);
    const dialog = await screen.findByRole("dialog", { name: "These cards may not fit" });
    expect(dialog.textContent).toMatch(/this browser's storage has about 10 B free/);
    await user.click(within(dialog).getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Nothing was imported.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });

  test("…and Import anyway goes on", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    await user.upload(folderInput(), [card("lib/a.json", "Ay"), card("lib/b.json", "Bee")]);
    await user.click(within(await screen.findByRole("dialog", { name: "These cards may not fit" })).getByRole("button", { name: "Import anyway" }));
    expect((await summary()).textContent).toBe("Imported 2 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
  });

  test("enough room, or no figure (memory mode): no dialog", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 0, quota: 10_000_000 });
    await user.upload(folderInput(), [card("lib/a.json", "Ay")]);
    expect((await summary()).textContent).toMatch(/^Imported 1 card;/);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("read-only: Import folder… is disabled", async () => {
    const workspace = await openWorkspace();
    await renderReadOnly(workspace, <ImportZone />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true));
    expect(folderInput().disabled).toBe(true);
  });
});

// The drop entries API (FileSystemEntry), faked: jsdom has none.
type Fake = { isFile: boolean; isDirectory: boolean; name: string; fullPath: string; file?: unknown; createReader?: unknown };
const fileEntry = (path: string, file: File): Fake => ({
  isFile: true, isDirectory: false, name: file.name, fullPath: `/${path}`, file: (ok: (f: File) => void) => ok(file),
});
const dirEntry = (path: string, children: Fake[]): Fake => ({
  isFile: false, isDirectory: true, name: path.slice(path.lastIndexOf("/") + 1), fullPath: `/${path}`,
  // readEntries hands out a few entries per call, then [] (as browsers do).
  createReader: () => {
    let at = 0;
    return { readEntries: (ok: (e: Fake[]) => void) => { const part = children.slice(at, at + 2); at += 2; ok(part); } };
  },
});
const plain = (name: string, value: unknown) => new File([encode(value) as BlobPart], name);

function drop(items: { entry: Fake | null; file: File | null }[]) {
  const dataTransfer = {
    types: ["Files"],
    files: items.map((i) => i.file).filter((f): f is File => f !== null),
    items: items.map((i) => ({ kind: "file", webkitGetAsEntry: () => i.entry, getAsFile: () => i.file })),
  };
  const e = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", { value: dataTransfer });
  act(() => void window.dispatchEvent(e));
  return e;
}

describe("dropping a folder", () => {
  test("walks the folder through directory readers and imports as Import folder… does", async () => {
    const { workspace } = await setup();
    const folder = dirEntry("lib", [
      fileEntry("lib/a.json", plain("a.json", v1Card("Ay"))),
      fileEntry("lib/.DS_Store", plain(".DS_Store", "")),
      dirEntry("lib/sub", [fileEntry("lib/sub/b.json", plain("b.json", v1Card("Bee"))), fileEntry("lib/sub/c.txt", plain("c.txt", ""))]),
      dirEntry("lib/Aria.v4", [fileEntry("lib/Aria.v4/ccedit-folder.json", plain("ccedit-folder.json", {})), fileEntry("lib/Aria.v4/card.json", plain("card.json", {}))]),
      fileEntry("lib/d.json", plain("d.json", v1Card("Dee"))),
    ]);
    const e = drop([{ entry: folder, file: new File([], "lib") }]);
    expect(e.defaultPrevented).toBe(true);
    expect((await summary()).textContent).toBe("Imported 3 cards; 0 already in the workspace; 0 failed; 4 other files skipped");
    expect((await workspace.summaries()).map((s) => s.name).sort()).toEqual(["Ay", "Bee", "Dee"]);
    expect(screen.getByText(/a card folder — pack it with/).closest("li")!.textContent).toMatch(/lib\/Aria\.v4: a card folder/);
  });

  test("an item the browser gives no entry for is reported; the rest of the drop goes on", async () => {
    const { workspace } = await setup();
    drop([
      { entry: null, file: new File([], "Mystery") },
      { entry: dirEntry("lib", [fileEntry("lib/a.json", plain("a.json", v1Card("Ay")))]), file: new File([], "lib") },
    ]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped");
    expect(screen.getByText("Mystery").closest("li")!.textContent).toMatch(/couldn't be imported: not a file or folder this browser can read/);
    expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Ay"]);
  });

  test("dropped files (no folder) still import as before, with no summary line", async () => {
    const { workspace } = await setup();
    const spy = vi.spyOn(workspace, "importFiles");
    const a = plain("aria.json", v2Card());
    drop([{ entry: fileEntry("aria.json", a), file: a }]);
    await waitFor(async () => expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Aria"]));
    expect(spy.mock.calls.map((c) => c[0].map((f) => f.name))).toEqual([["aria.json"]]);
    expect(screen.queryByText(/^Imported/)).toBeNull();
  });

  test("a failing directory reader fails that folder with its reason", async () => {
    await setup();
    const broken: Fake = { ...dirEntry("lib/locked", []), createReader: () => ({ readEntries: (_ok: unknown, fail: (e: Error) => void) => fail(new Error("permission denied")) }) };
    drop([{ entry: dirEntry("lib", [broken, fileEntry("lib/a.json", plain("a.json", v1Card("Ay")))]), file: new File([], "lib") }]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 1 failed; 0 other files skipped");
    expect(screen.getByText("lib/locked").closest("li")!.textContent).toMatch(/couldn't be imported: the folder couldn't be read: permission denied/);
  });
});

describe("reading a dropped folder", () => {
  /** A file entry whose file() answers only when `gate` is released; `read` records that it was asked. */
  const gated = (path: string, file: File, gate: Promise<void>, read: string[]): Fake => ({
    isFile: true, isDirectory: false, name: file.name, fullPath: `/${path}`,
    file: (ok: (f: File) => void) => { read.push(path); void gate.then(() => ok(file)); },
  });

  test("shows how many files it has read so far, and finishes into the normal import", async () => {
    const { workspace } = await setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const read: string[] = [];
    const folder = dirEntry("lib", [
      fileEntry("lib/a.json", plain("a.json", v1Card("Ay"))),
      gated("lib/b.json", plain("b.json", v1Card("Bee")), gate, read),
    ]);
    drop([{ entry: folder, file: new File([], "lib") }]);
    const status = await screen.findByText(/^Reading the folder… 1 file/);
    expect(within(status.closest("p")!).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true);
    act(() => release());
    expect((await summary()).textContent).toBe("Imported 2 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(screen.queryByText(/^Reading the folder/)).toBeNull();
    expect((await workspace.summaries()).map((s) => s.name).sort()).toEqual(["Ay", "Bee"]);
  });

  test("Cancel stops the walk where it is, imports nothing and says so", async () => {
    const { workspace, user } = await setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const read: string[] = [];
    const folder = dirEntry("lib", [
      fileEntry("lib/a.json", plain("a.json", v1Card("Ay"))),
      gated("lib/b.json", plain("b.json", v1Card("Bee")), gate, read),
      fileEntry("lib/c.json", plain("c.json", v1Card("Cee"))),
      dirEntry("lib/sub", [fileEntry("lib/sub/d.json", plain("d.json", v1Card("Dee")))]),
    ]);
    drop([{ entry: folder, file: new File([], "lib") }]);
    await screen.findByText(/^Reading the folder… 1 file/);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => release());
    expect((await screen.findByText("Cancelled while reading the folder. Nothing was imported.")).closest("p")!.getAttribute("role")).toBe("status");
    expect(screen.queryByText(/^Reading the folder/)).toBeNull();
    expect(await workspace.summaries()).toEqual([]);
    expect(read).toEqual(["lib/b.json"]);
    // Imports work again afterwards.
    drop([{ entry: dirEntry("lib2", [fileEntry("lib2/e.json", plain("e.json", v1Card("Eee")))]), file: new File([], "lib2") }]);
    expect((await summary()).textContent).toBe("Imported 1 card; 0 already in the workspace; 0 failed; 0 other files skipped");
  });
});

describe("overlapping imports and a lost lock", () => {
  const manyFiles = () => Array.from({ length: 45 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`));

  test("a drop during a running folder import is ignored with a notice; Cancel stays cancelled", async () => {
    const { workspace, user } = await setup();
    const real = workspace.importFiles.bind(workspace);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => { await gate; return real(batch); });
    await user.upload(folderInput(), manyFiles());
    await screen.findByText("Importing 20 of 45…");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(folderInput().disabled).toBe(true);
    const a = plain("a.json", v1Card("Ay"));
    const e = drop([{ entry: dirEntry("lib", [fileEntry("lib/a.json", a)]), file: new File([], "lib") }]);
    expect(e.defaultPrevented).toBe(true);
    drop([{ entry: fileEntry("a.json", a), file: a }]);
    await waitFor(() => expect(screen.getAllByText("An import is already running")).toHaveLength(2));
    act(() => release());
    expect((await summary()).textContent).toBe("Cancelled after 20 of 45 files. Imported 20 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy).toHaveBeenCalledTimes(1);
    expect((await workspace.summaries()).map((s) => s.name)).not.toContain("Ay");
  });

  test("a drop while the storage dialog is open is ignored too", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    await user.upload(folderInput(), [card("lib/a.json", "Ay")]);
    await screen.findByRole("dialog", { name: "These cards may not fit" });
    drop([{ entry: dirEntry("lib", [fileEntry("lib/z.json", plain("z.json", v1Card("Zed")))]), file: new File([], "lib") }]);
    expect(await screen.findByText("An import is already running")).toBeTruthy();
  });

  test("a tab that turns read-only between batches stops, and the summary says so", async () => {
    const workspace = await openWorkspace();
    const name = `ccedit-lock-flip-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={workspace} lock={mine}><ImportZone /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    const real = workspace.importFiles.bind(workspace);
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => {
      const r = await real(batch);
      const other = testLock(name);
      await other.start();
      other.takeOver();
      await waitFor(() => expect(mine.state).toBe("read-only"));
      return r;
    });
    await userEvent.setup().upload(folderInput(), manyFiles());
    expect((await screen.findByText(/^Stopped: /)).textContent).toBe("Stopped: this tab became read-only after 20 of 45 files. Imported 20 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("one import at a time, and notices that name the path", () => {
  const paste = (text: string) => {
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { getData: () => text } });
    act(() => void window.dispatchEvent(e));
  };

  test("a paste and the Import button during a folder import are ignored with a notice; the busy state stays", async () => {
    const { workspace, user } = await setup();
    const real = workspace.importFiles.bind(workspace);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => { await gate; return real(batch); });
    await user.upload(folderInput(), Array.from({ length: 25 }, (_, i) => card(`many/c${String(i).padStart(2, "0")}.json`, `Card ${i}`)));
    await screen.findByText("Importing 20 of 25…");
    paste(JSON.stringify(v1Card("Pasted")));
    fireEvent.change(screen.getByTestId("import-input"), { target: { files: [picked("x.json", encode(v1Card("Other")))] } });
    await waitFor(() => expect(screen.getAllByText("An import is already running")).toHaveLength(2));
    expect(screen.getByRole("button", { name: "Import folder…" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Importing 20 of 25…")).toBeTruthy();
    act(() => release());
    expect((await summary()).textContent).toBe("Imported 25 cards; 0 already in the workspace; 0 failed; 0 other files skipped");
    expect(spy).toHaveBeenCalledTimes(2);
    expect((await workspace.summaries()).map((s) => s.name)).not.toContain("Pasted");
  });

  test("the notice's Dismiss button has a proper label", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    await user.upload(folderInput(), [card("lib/a.json", "Ay")]);
    await screen.findByRole("dialog", { name: "These cards may not fit" });
    paste(JSON.stringify(v1Card("Pasted")));
    await screen.findByText("An import is already running");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss notice", hidden: true }));
    expect(screen.queryByText("An import is already running")).toBeNull();
  });

  test("two files with one name in different folders: a failure names the right path", async () => {
    const { workspace, user } = await setup();
    await user.upload(folderInput(), [card("lib/a/card.json", "Ay"), picked("lib/b/card.json", "{ not json"), card("lib/c/card.json", "Cee")]);
    expect((await summary()).textContent).toBe("Imported 2 cards; 0 already in the workspace; 1 failed; 0 other files skipped");
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(within(problems).getByText("lib/b/card.json")).toBeTruthy();
    expect(within(problems).queryByText("lib/a/card.json")).toBeNull();
    expect((await workspace.summaries()).map((s) => s.name).sort()).toEqual(["Ay", "Cee"]);
  });

  test("a duplicate in a folder is counted in the summary, not listed", async () => {
    const { workspace, user } = await setup();
    await workspace.importFiles([{ name: "old.json", bytes: encode(v1Card("Dup")) }]);
    await user.upload(folderInput(), [card("lib/a/card.json", "Ay"), picked("lib/b/card.json", encode(v1Card("Dup")))]);
    expect((await summary()).textContent).toBe("Imported 1 card; 1 already in the workspace; 0 failed; 0 other files skipped");
    expect(screen.queryByText(/already in the workspace$/)).toBeNull();
    expect(screen.queryByText(/lib\/b\/card\.json/)).toBeNull();
  });
});

describe("many picked or dropped files", () => {
  const fileInput = () => screen.getByTestId("import-input") as HTMLInputElement;
  const many = (n: number) => Array.from({ length: n }, (_, i) => plain(`c${String(i).padStart(2, "0")}.json`, v1Card(`Card ${i}`)));

  test("three or more picked files import in batches of 20 with a progress line and a summary", async () => {
    const { workspace, user } = await setup();
    const real = workspace.importFiles.bind(workspace);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => {
      await gate;
      return real(batch);
    });
    await user.upload(fileInput(), many(45));
    expect((await screen.findByText("Importing 20 of 45…")).getAttribute("role")).toBe("status");
    act(() => release());
    expect((await summary()).textContent).toBe("Imported 45 cards; 0 already in the workspace; 0 failed");
    expect(spy.mock.calls.map((c) => c[0].length)).toEqual([20, 20, 5]);
    expect(fileInput().value).toBe("");
  });

  test("three picked files, one already in the workspace: counted in the summary, no duplicate notice", async () => {
    const { workspace, user } = await setup();
    await workspace.importFiles([{ name: "old.json", bytes: encode(v1Card("Dup")) }]);
    await user.upload(fileInput(), [plain("a.json", v1Card("Ay")), plain("b.json", v1Card("Bee")), plain("dup.json", v1Card("Dup"))]);
    expect((await summary()).textContent).toBe("Imported 2 cards; 1 already in the workspace; 0 failed");
    expect(screen.queryByText(/is already in the workspace/)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Show/ })).toBeNull();
  });

  test("Cancel stops picked files before the next batch", async () => {
    const { workspace, user } = await setup();
    const real = workspace.importFiles.bind(workspace);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const spy = vi.spyOn(workspace, "importFiles").mockImplementation(async (batch) => {
      await gate;
      return real(batch);
    });
    await user.upload(fileInput(), many(45));
    await screen.findByText("Importing 20 of 45…");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    act(() => release());
    expect((await summary()).textContent).toBe("Cancelled after 20 of 45 files. Imported 20 cards; 0 already in the workspace; 0 failed");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  test("a picked file that isn't a card fails with its reason; one that can't be read too; the rest import", async () => {
    const { workspace, user } = await setup();
    const unreadable = plain("gone.json", v1Card("Gone"));
    Object.defineProperty(unreadable, "arrayBuffer", { value: () => Promise.reject(new Error("the disk went away")) });
    await user.upload(fileInput(), [plain("a.json", v1Card("Ay")), new File(["just text"], "notes.json"), unreadable, plain("b.json", v1Card("Bee"))]);
    expect((await summary()).textContent).toBe("Imported 2 cards; 0 already in the workspace; 2 failed");
    const problems = screen.getByRole("list", { name: "Import problems" });
    expect(within(problems).getByText("notes.json").closest("li")!.textContent).toMatch(/couldn't be imported/);
    expect(within(problems).getByText("gone.json").closest("li")!.textContent).toMatch(/it couldn't be read: the disk went away/);
    expect((await workspace.summaries()).map((s) => s.name).sort()).toEqual(["Ay", "Bee"]);
  });

  test("picked files that may not fit in storage are asked about first", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    const spy = vi.spyOn(workspace, "importFiles");
    await user.upload(fileInput(), many(3));
    const dialog = await screen.findByRole("dialog", { name: "These cards may not fit" });
    await user.click(within(dialog).getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Nothing was imported.")).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
  });

  test("one or two picked files import as before: one call, no summary, no storage question", async () => {
    const { workspace, user } = await setup();
    vi.spyOn(workspace, "usage").mockResolvedValue({ used: 1000, quota: 1010 });
    const spy = vi.spyOn(workspace, "importFiles");
    await user.upload(fileInput(), many(2));
    await waitFor(async () => expect((await workspace.summaries()).length).toBe(2));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/^Imported/)).toBeNull();
  });

  test("three or more dropped loose files are batched the same way", async () => {
    const { workspace } = await setup();
    const spy = vi.spyOn(workspace, "importFiles");
    const files = many(25);
    drop(files.map((f) => ({ entry: fileEntry(f.name, f), file: f })));
    expect((await summary()).textContent).toBe("Imported 25 cards; 0 already in the workspace; 0 failed");
    expect(spy.mock.calls.map((c) => c[0].length)).toEqual([20, 5]);
  });
});
