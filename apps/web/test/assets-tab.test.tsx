import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, textChunk, writeChunks, type Json, type JsonObject } from "@ccedit/core";
import { ASSET_FILE_LIMIT, type CardId, type Workspace } from "@ccedit/workspace";
import { AssetsTab, mainIconOps, moveAssetOps } from "../src/editor/AssetsTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };

/** A 1×1 PNG (IDAT as a stored zlib block) with `extra` tEXt chunks; `card` goes in a ccv3 chunk. */
function png(card?: unknown, marker = 0): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const raw = [0, 255, marker & 255, 0, 255];
  let s1 = 1;
  let s2 = 0;
  for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
  return writeChunks([
    { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
    { type: "IDAT", data: idat },
    ...(card === undefined ? [] : [textChunk("ccv3", encode(card).toBase64())]),
    { type: "IEND", data: new Uint8Array() },
  ]);
}
const pngFile = (name: string, marker = 1) => new File([png(undefined, marker) as Uint8Array<ArrayBuffer>], name, { type: "image/png" });

let n = 0;
beforeEach(() => {
  vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: vi.fn(() => `blob:asset-${++n}`), revokeObjectURL: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

async function setup(assets: unknown[] = [ICON], asPng = true) {
  const workspace = await openWorkspace();
  const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets } };
  const r = asPng
    ? await workspace.importFiles([{ name: "pic.png", bytes: png(card) }])
    : await workspace.importFiles([{ name: "pic.json", bytes: encode(card) }]);
  const id = r.imported[0]!;
  await renderWithWorkspace(workspace, <AssetsTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("asset ops", () => {
  test("set main icon renames the old main and moves its variants along", () => {
    const card: JsonObject = { data: { assets: [
      { type: "icon", uri: "a", name: "main", ext: "png" },
      { type: "icon", uri: "b", name: "alt", ext: "png" },
      { type: "icon", uri: "c", name: "main-en", ext: "png", lang: "en", variant_of: "main" },
      { type: "icon", uri: "d", name: "alt-en", ext: "png", lang: "en", variant_of: "alt" },
      { type: "background", uri: "e", name: "main", ext: "png" },
    ] } };
    const ops = mainIconOps(card, 1);
    const next = (ops[0] as { value: JsonObject[] }).value;
    expect(next.map((a) => [a.name, a.variant_of])).toEqual([["icon", undefined], ["main", undefined], ["main-en", "icon"], ["alt-en", "main"], ["main", undefined]]);
    expect(mainIconOps(card, 4)).toEqual([]);
    expect(mainIconOps(card, 2)).toEqual([]);
    expect(moveAssetOps(card, 0, 9)).toEqual([]);
    expect(tabForPath("card", "/data/assets/2/alt")).toBe("assets");
  });
});

describe("Assets tab", () => {
  test("shows each asset with a preview; the picture icon is the main icon", async () => {
    await setup([ICON, { type: "background", uri: "https://x.test/bg.png", name: "bg", ext: "png" }]);
    const icon = await screen.findByRole("group", { name: "main (icon)" });
    await waitFor(() => expect(within(icon).getByRole("img").getAttribute("src")).toMatch(/^blob:asset-/));
    expect(within(icon).getByText("Main icon")).toBeTruthy();
    const bg = screen.getByRole("group", { name: "bg (background)" });
    expect(within(bg).getByText("A file on the web (not loaded)")).toBeTruthy();
    expect(document.querySelector('[data-path="/data/assets/1/alt"]')).not.toBeNull();
  });

  test("Add a file: an embedded asset of the chosen type, undoable", async () => {
    const { workspace, id, user } = await setup();
    await user.selectOptions(await screen.findByLabelText("Type of the new asset"), "emotion");
    await user.upload(screen.getByLabelText("Add a file as an asset"), pngFile("Happy face.png"));
    await waitFor(async () => expect(await at(workspace, id, "/data/assets/1")).toEqual(
      { type: "emotion", uri: "embeded://assets/emotion/images/Happy_face.png", name: "Happy face", ext: "png" }));
    const row = await screen.findByRole("group", { name: "Happy face (emotion)" });
    await waitFor(() => expect(within(row).getByRole("img")).toBeTruthy());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/assets")).toEqual([ICON]);
  });

  test("a file over 512 MiB is refused before it is read", async () => {
    const { workspace, id, user } = await setup();
    const spy = vi.spyOn(workspace, "addAsset");
    const big = pngFile("huge.png");
    Object.defineProperty(big, "size", { value: ASSET_FILE_LIMIT + 1 });
    const read = vi.spyOn(big, "arrayBuffer");
    await user.upload(await screen.findByLabelText("Add a file as an asset"), big);
    expect((await screen.findByRole("alert")).textContent).toMatch(/huge\.png is larger than 512 MiB/);
    expect(spy).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(await at(workspace, id, "/data/assets")).toEqual([ICON]);
  });

  test("replacing the picture icon's file reloads its preview (imageRev); a non-PNG is refused", async () => {
    const { workspace, id, user } = await setup();
    const icon = await screen.findByRole("group", { name: "main (icon)" });
    await waitFor(() => expect(within(icon).getByRole("img")).toBeTruthy());
    const before = within(icon).getByRole("img").getAttribute("src");
    await user.upload(within(icon).getByLabelText("Replace the file of main"), pngFile("new.png", 7));
    await waitFor(() => expect(within(screen.getByRole("group", { name: "main (icon)" })).getByRole("img").getAttribute("src")).not.toBe(before));
    expect(workspace.canUndo(id)).toBe(true);
    await user.upload(within(screen.getByRole("group", { name: "main (icon)" })).getByLabelText("Replace the file of main"),
      new File([new Uint8Array([0xff, 0xd8, 0xff])], "photo.jpg", { type: "image/jpeg" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/must be a PNG/);
  });

  test("replace an embedded file, edit fields, set main icon, move, remove", async () => {
    const { workspace, id, user } = await setup([ICON], false);
    await user.selectOptions(await screen.findByLabelText("Type of the new asset"), "icon");
    await user.upload(screen.getByLabelText("Add a file as an asset"), pngFile("second.png"));
    const second = await screen.findByRole("group", { name: "second (icon)" });
    await user.upload(within(second).getByLabelText("Replace the file of second"), pngFile("again.png", 3));
    await waitFor(async () => expect(await at(workspace, id, "/data/assets/1/uri")).toBe("embeded://assets/icon/images/second-2.png"));
    // The row is keyed by uri and index, so a replaced file remounts it.
    const replaced = await screen.findByRole("group", { name: "second (icon)" });
    await user.type(within(replaced).getByRole("textbox", { name: "Alt text" }), "A second look");
    await user.selectOptions(within(replaced).getByLabelText("Rating"), "mature");
    await waitFor(async () => expect(await at(workspace, id, "/data/assets/1/rating")).toBe("mature"));
    expect(await at(workspace, id, "/data/assets/1/alt")).toBe("A second look");
    await user.click(within(screen.getByRole("group", { name: "second (icon)" })).getByRole("button", { name: "Set as main icon" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/assets")) as JsonObject[]).map((a) => a.name)).toEqual(["icon", "main"]));
    await user.click(within(await screen.findByRole("group", { name: "icon (icon)" })).getByRole("button", { name: "Move down" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/assets")) as JsonObject[]).map((a) => a.name)).toEqual(["main", "icon"]));
    await user.click(within(await screen.findByRole("group", { name: "icon (icon)" })).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/assets")) as JsonObject[]).map((a) => a.name)).toEqual(["main"]));
    // The replaced file is let go: the export leaves it out and says so.
    const preview = await workspace.previewExport(id, { format: "charx", target: "v4" });
    expect(preview.map((c) => [c.kind, c.path])).toEqual([["loss", "embeded://assets/icon/images/second.png"]]);
  });

  test("a card without an assets list shows the default icon; editing it writes the list", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <AssetsTab id={id} />);
    expect(await screen.findByText(/no assets list, which means the default icon/)).toBeTruthy();
    const user = userEvent.setup();
    await user.type(within(screen.getByRole("group", { name: "main (icon)" })).getByRole("textbox", { name: "Alt text" }), "Me{Enter}");
    await user.click(screen.getByLabelText("Type of the new asset"));
    await waitFor(async () => expect(await at(workspace, id, "/data/assets")).toEqual([{ ...ICON, alt: "Me" }]));
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const r = await workspace.importFiles([{ name: "pic.png", bytes: png({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets: [ICON, { ...ICON, name: "two" }] } }) }]);
    await renderReadOnly(workspace, <AssetsTab id={r.imported[0]!} />);
    await screen.findByRole("group", { name: "main (icon)" });
    // Viewing a picture full size changes nothing, so it stays enabled (phase 6 §4); every other button is disabled.
    const [edits, views] = [screen.getAllByRole("button").filter((b) => !/full size$/.test(b.getAttribute("aria-label") ?? "")),
      screen.getAllByRole("button", { name: /full size$/ })];
    for (const b of edits) expect((b as HTMLButtonElement).disabled).toBe(true);
    expect(views.map((b) => (b as HTMLButtonElement).disabled)).toEqual([false, false]);
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox")) expect((t as HTMLInputElement).readOnly).toBe(true);
    for (const f of document.querySelectorAll<HTMLInputElement>('input[type="file"]')) expect(f.disabled).toBe(true);
  });
});
