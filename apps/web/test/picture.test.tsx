import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { textChunk, writeChunks } from "@ccedit/core";
import { MemoryStore, Workspace } from "@ccedit/workspace";
import { CardList } from "../src/list/CardList.tsx";
import { AssetsTab } from "../src/editor/AssetsTab.tsx";
import { PictureDialog, pictureType } from "../src/picture/PictureDialog.tsx";
import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

/** A `width`×1 PNG (IDAT as a stored zlib block); `card` goes in a ccv3 chunk. */
function png(card?: unknown, width = 1): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const raw = [0, ...Array.from({ length: width }, () => [255, 0, 0, 255]).flat()];
  let s1 = 1;
  let s2 = 0;
  for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
  return writeChunks([
    { type: "IHDR", data: new Uint8Array([...u32(width), ...u32(1), 8, 6, 0, 0, 0]) },
    { type: "IDAT", data: idat },
    ...(card === undefined ? [] : [textChunk("ccv3", encode(card).toBase64())]),
    { type: "IEND", data: new Uint8Array() },
  ]);
}

let n = 0;
let made: Blob[] = [];
// jsdom has no object URLs: the two functions exist for this file (so they can be spied on), and are removed after it.
beforeAll(() => {
  for (const name of ["createObjectURL", "revokeObjectURL"]) Object.defineProperty(URL, name, { configurable: true, writable: true, value: () => "" });
});
afterAll(() => {
  for (const name of ["createObjectURL", "revokeObjectURL"]) delete (URL as unknown as Record<string, unknown>)[name];
});
beforeEach(() => {
  made = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((b) => { made.push(b as Blob); return `blob:pic-${++n}`; });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const revoked = () => vi.mocked(URL.revokeObjectURL).mock.calls.map((c) => c[0]);
const loaded = (img: HTMLElement, width: number, height: number) => {
  Object.defineProperty(img, "naturalWidth", { value: width });
  Object.defineProperty(img, "naturalHeight", { value: height });
  fireEvent.load(img);
};

describe("PictureDialog", () => {
  test("Fit by default, 100% on request; pixel and file size; its own blob URL revoked when it closes", async () => {
    const bytes = png();
    const onOpenChange = vi.fn();
    const { rerender } = render(<PictureDialog open bytes={bytes} label="Picture of Aria" onOpenChange={onOpenChange} />);
    const dialog = screen.getByRole("dialog", { name: "Picture of Aria" });
    const img = within(dialog).getByRole("img", { name: "Picture of Aria" });
    const url = img.getAttribute("src")!;
    expect(url).toMatch(/^blob:pic-/);
    expect(made.at(-1)!.type).toBe("image/png");
    expect(within(dialog).getByText(`${bytes.length} B`)).toBeTruthy();
    loaded(img, 640, 480);
    expect(within(dialog).getByText(`640 × 480 pixels · ${bytes.length} B`)).toBeTruthy();
    const fit = within(dialog).getByRole("button", { name: "Fit" });
    const full = within(dialog).getByRole("button", { name: "100%" });
    expect(fit.getAttribute("aria-pressed")).toBe("true");
    expect(img.className).toBe("picture fit");
    fireEvent.click(full);
    expect(full.getAttribute("aria-pressed")).toBe("true");
    expect(fit.getAttribute("aria-pressed")).toBe("false");
    expect(img.className).toBe("picture natural");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(revoked()).not.toContain(url);
    rerender(<PictureDialog open={false} bytes={bytes} label="Picture of Aria" onOpenChange={onOpenChange} />);
    expect(revoked()).toContain(url);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a picture that won't decode: \"This picture can't be shown\" with its file size", () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    render(<PictureDialog open bytes={bytes} label="Broken" onOpenChange={() => undefined} />);
    fireEvent.error(screen.getByRole("img", { name: "Broken" }));
    const dialog = screen.getByRole("dialog", { name: "Broken" });
    expect(within(dialog).getByText("This picture can't be shown (5 B).")).toBeTruthy();
    expect(within(dialog).queryByRole("img")).toBeNull();
  });

  test("while the bytes load it says so", () => {
    render(<PictureDialog open bytes={undefined} label="Later" onOpenChange={() => undefined} />);
    expect(within(screen.getByRole("dialog", { name: "Later" })).getByText("Loading the picture…")).toBeTruthy();
    expect(made).toEqual([]);
  });

  test("pictureType reads the file's signature", () => {
    const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
    expect(pictureType(png())).toBe("image/png");
    expect(pictureType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(pictureType(new Uint8Array(ascii("GIF89a")))).toBe("image/gif");
    expect(pictureType(new Uint8Array(ascii("RIFF\0\0\0\0WEBPVP8 ")))).toBe("image/webp");
    expect(pictureType(new Uint8Array(ascii("\0\0\0\x1cftypavif")))).toBe("image/avif");
    expect(pictureType(new TextEncoder().encode(" <?xml version=\"1.0\"?><svg xmlns=\"http://www.w3.org/2000/svg\"/>"))).toBe("image/svg+xml");
    expect(pictureType(new Uint8Array([1, 2, 3]))).toBe("");
  });
});

describe("from the card list", () => {
  async function listWithPicture(readOnly = false) {
    const workspace = await openWorkspace();
    await workspace.importFiles([{ name: "pic.png", bytes: png({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic" } }) }]);
    await importCard(workspace, v4Card({ name: "Plain" }), "plain.json");
    await (readOnly ? renderReadOnly : renderWithWorkspace)(workspace, <CardList />);
    return workspace;
  }

  test("the thumbnail opens the picture full size; Escape closes it and focus returns to the thumbnail", async () => {
    await listWithPicture();
    const user = userEvent.setup();
    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
    // The thumbnail is decorative (alt=""), so it is found by tag, not by role.
    await waitFor(() => expect(thumb.querySelector("img")?.getAttribute("src")).toMatch(/^blob:pic-/));
    const thumbUrl = thumb.querySelector("img")!.getAttribute("src")!;
    expect(screen.queryByRole("button", { name: "View the picture of Plain full size" })).toBeNull();
    await user.click(thumb);
    const dialog = await screen.findByRole("dialog", { name: "Picture of Pic" });
    const img = await within(dialog).findByRole("img", { name: "Picture of Pic" });
    const url = img.getAttribute("src")!;
    expect(url).not.toBe(thumbUrl);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "View the picture of Pic full size" }));
    expect(revoked()).toContain(url);
    expect(revoked()).not.toContain(thumbUrl);
    // Opening the picture didn't open the card.
    expect(screen.getByRole("button", { name: /^Pic/ }).getAttribute("aria-current")).toBeNull();
  });

  test("focus returns to the button that was clicked even where a click does not focus it (Safari, Firefox on macOS)", async () => {
    await listWithPicture();
    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
    // fireEvent.click moves no focus, as those browsers' clicks on a button don't: document.activeElement stays the body.
    expect(document.activeElement).not.toBe(thumb);
    fireEvent.click(thumb);
    await screen.findByRole("dialog", { name: "Picture of Pic" });
    await userEvent.setup().keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(thumb);
  });

  test("when that row has been unmounted by closing time, focus goes to the same card's row", async () => {
    await listWithPicture();
    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
    fireEvent.click(thumb);
    await screen.findByRole("dialog", { name: "Picture of Pic" });
    // The list re-renders its rows (a virtual row scrolled away and back): the clicked button is a new element.
    const search = screen.getByRole("searchbox", { name: "Search name or creator", hidden: true });
    fireEvent.change(search, { target: { value: "zzz" } });
    await waitFor(() => expect(thumb.isConnected).toBe(false));
    fireEvent.change(search, { target: { value: "" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "View the picture of Pic full size", hidden: true }).isConnected).toBe(true));
    await userEvent.setup().keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "View the picture of Pic full size" }));
    expect(document.activeElement).not.toBe(thumb);
  });

  test("the bytes refresh when the card's picture changes while the dialog is open", async () => {
    let id = 0;
    const open = (name: string, width = 1) => png({ spec: "chara_card_v3", spec_version: "3.0", data: { name } }, width);
    const workspace = await Workspace.open({ store: new MemoryStore(), uuid: () => `card-${++id}` });
    await workspace.importFiles([{ name: "pic.png", bytes: open("Pic") }]);
    const other = await Workspace.open({ store: new MemoryStore(), uuid: () => "card-1" });
    await other.importFiles([{ name: "pic.png", bytes: open("Pic", 8) }]);
    const { bytes: backup } = await other.backup();
    await renderWithWorkspace(workspace, <CardList />);
    fireEvent.click(await screen.findByRole("button", { name: "View the picture of Pic full size" }));
    const dialog = await screen.findByRole("dialog", { name: "Picture of Pic" });
    const before = (await within(dialog).findByRole("img", { name: "Picture of Pic" })).getAttribute("src");
    const first = made.at(-1)!.size;
    expect(first).toBe((await workspace.image("card-1"))!.length);
    await workspace.restore(backup, async () => "replace");
    const second = (await other.image("card-1"))!.length;
    expect(second).not.toBe(first);
    await waitFor(() => expect(made.at(-1)!.size).toBe(second));
    await waitFor(() => expect(within(screen.getByRole("dialog", { name: "Picture of Pic" })).getByRole("img", { name: "Picture of Pic" }).getAttribute("src")).not.toBe(before));
  });

  test("works in a read-only tab", async () => {
    await listWithPicture(true);
    await waitFor(() => expect(screen.getByRole("button", { name: "New" })).toHaveProperty("disabled", true));
    const thumb = await screen.findByRole("button", { name: "View the picture of Pic full size" });
    expect(thumb).toHaveProperty("disabled", false);
    await userEvent.setup().click(thumb);
    expect(await within(await screen.findByRole("dialog", { name: "Picture of Pic" })).findByRole("img", { name: "Picture of Pic" })).toBeTruthy();
  });
});

describe("from the Assets tab", () => {
  const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

  async function assets(readOnly = false) {
    const workspace = await openWorkspace();
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets: [
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "emotion", uri: `data:image/png;base64,${DOT}`, name: "dot", ext: "png" },
      { type: "background", uri: "https://x.test/bg.png", name: "bg", ext: "png" },
    ] } };
    const id = (await workspace.importFiles([{ name: "pic.png", bytes: png(card) }])).imported[0]!;
    await (readOnly ? renderReadOnly : renderWithWorkspace)(workspace, <AssetsTab id={id} />);
    return { workspace, id };
  }

  test("the main picture and an inline picture open full size; a web picture has nothing to open", async () => {
    const { workspace, id } = await assets();
    const user = userEvent.setup();
    const main = await screen.findByRole("group", { name: "main (icon)" });
    await user.click(await within(main).findByRole("button", { name: "View main full size" }));
    let dialog = await screen.findByRole("dialog", { name: "main (icon)" });
    expect(made.at(-1)!.size).toBe((await workspace.image(id))!.length);
    await user.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(within(main).getByRole("button", { name: "View main full size" }));

    const dot = screen.getByRole("group", { name: "dot (emotion)" });
    await user.click(within(dot).getByRole("button", { name: "View dot full size" }));
    dialog = await screen.findByRole("dialog", { name: "dot (emotion)" });
    expect(made.at(-1)!.size).toBe(Uint8Array.fromBase64(DOT).length);
    expect(within(dialog).getByText(`${Uint8Array.fromBase64(DOT).length} B`)).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(within(screen.getByRole("group", { name: "bg (background)" })).queryByRole("button", { name: /full size/ })).toBeNull();
  });

  test("works in a read-only tab", async () => {
    await assets(true);
    const main = await screen.findByRole("group", { name: "main (icon)" });
    const open = await within(main).findByRole("button", { name: "View main full size" });
    await waitFor(() => expect(within(main).getByRole("button", { name: "Remove" })).toHaveProperty("disabled", true));
    expect(open).toHaveProperty("disabled", false);
    await userEvent.setup().click(open);
    expect(await screen.findByRole("dialog", { name: "main (icon)" })).toBeTruthy();
  });
});

describe("media type and a vanished picture", () => {
  test("a known type is used as given, so an SVG with a BOM or a late <svg> still shows", () => {
    const svg = new TextEncoder().encode(`\uFEFF<?xml version="1.0"?>${" ".repeat(600)}<svg xmlns="http://www.w3.org/2000/svg"/>`);
    expect(pictureType(svg)).toBe("");
    render(<PictureDialog open bytes={svg} type="image/svg+xml" label="Vector" onOpenChange={() => undefined} />);
    expect(made.at(-1)!.type).toBe("image/svg+xml");
  });

  test("without a known type the first bytes decide", () => {
    render(<PictureDialog open bytes={png()} label="Sniffed" onOpenChange={() => undefined} />);
    expect(made.at(-1)!.type).toBe("image/png");
  });

  test("the Assets tab's dialog does not reopen by itself after the picture goes away and comes back (undo)", async () => {
    const workspace = await openWorkspace();
    const doc = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic" } };
    const id = (await workspace.importFiles([{ name: "pic.png", bytes: png(doc) }])).imported[0]!;
    await workspace.addAsset(id, { name: "dot.png", bytes: png(), type: "emotion" });
    await renderWithWorkspace(workspace, <AssetsTab id={id} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "View dot full size" }));
    await screen.findByRole("dialog", { name: "dot (emotion)" });
    // A file name with a non-picture extension: no preview any more (the row itself stays).
    await workspace.edit(id, [{ op: "add", path: "/data/assets/1/ext", value: "txt" }], "Not a picture");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await workspace.undo(id);
    await screen.findByRole("button", { name: "View dot full size" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
