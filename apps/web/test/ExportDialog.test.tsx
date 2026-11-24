import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { liftFile, liftJson, validate, writeChunks } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { download } from "../src/download.ts";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { useState } from "react";
import { CharacterTab } from "../src/editor/CharacterTab.tsx";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

beforeEach(() => vi.mocked(download).mockClear());

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const UNTIDY = (() => {
  const doc = liftJson(MINIMAL).doc;
  Object.assign(doc.data as Record<string, unknown>, { first_mes: "Hi {{User}}" });
  return doc;
})();
const TAGGED = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Tagged", tags: ["nsfw"] } };
const BOOK = { spec: "lorebook_v3", data: { name: "Book", entries: [{ keys: ["castle"], content: "A castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} } };

async function setup(files: [string, unknown][]) {
  const ws = await openWorkspace();
  const ids: CardId[] = [];
  for (const [name, value] of files) ids.push(await importCard(ws, value, name));
  return { ws, ids };
}

describe("ExportDialog", () => {
  test("exports one card as V4 JSON with provenance; the download lifts and validates", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).getByLabelText("JSON")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText(/provenance/)).toHaveProperty("checked", true);
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes, type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.v4.json");
    expect(type).toBe("application/json");
    const lifted = liftFile(bytes, name);
    expect(lifted.report.form).toBe("v4");
    expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
    const written = JSON.parse(new TextDecoder().decode(bytes));
    expect(written.data.extensions.ccedit.source.fileName).toBe("minimal.json");
    expect(await within(dialog).findByText("Downloaded minimal.v4.json.")).toBeTruthy();
  });

  test("Tidy macros is on by default and tidies the download", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["untidy.json", UNTIDY]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/^1 card: Minimal/);
    expect(within(dialog).getByLabelText(/Tidy macros/)).toHaveProperty("checked", true);
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.first_mes).toBe("Hi {{user}}");
  });

  test("Tidy macros off leaves the spelling as written", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["untidy.json", UNTIDY]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/^1 card: Minimal/);
    await user.click(within(dialog).getByLabelText(/Tidy macros/));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.first_mes).toBe("Hi {{User}}");
  });

  test("provenance off leaves no source record", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText(/provenance/));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const written = JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1]));
    expect(written.data.extensions.ccedit?.source).toBeUndefined();
  });

  test("a card that can't be written as PNG is listed as a failure", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    // An embedded main icon that isn't a PNG: PNG is offered (phase 4 §2.5), and the writer refuses the file.
    await ws.addAsset(ids[0]!, { name: "main.jpg", bytes: new Uint8Array([1]), type: "icon" });
    await ws.flush();
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/^1 card: Minimal/);
    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
    await user.click(within(dialog).getByLabelText("PNG"));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    const failures = await within(dialog).findByRole("alert", { name: "Export failures" });
    expect(failures.textContent).toMatch(/^Minimal: .*picture/);
    expect(download).not.toHaveBeenCalled();
  });

  test("a lorebook-only selection offers JSON only", async () => {
    const { ws, ids } = await setup([["book.json", BOOK]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText("Lorebooks are written as JSON only.");
    expect(within(dialog).getByLabelText("JSON")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", true);
    expect(within(dialog).getByLabelText("CHARX")).toHaveProperty("disabled", true);
  });

  test("pending judgements warn but don't block; several cards give one zip", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["tagged.json", TAGGED], ["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    expect((await within(dialog).findByText(/judgements still need review/)).textContent).toContain("Tagged");
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(vi.mocked(download).mock.calls[0]!.slice(0, 1)).toEqual(["ccedit-export.zip"]);
    expect(vi.mocked(download).mock.calls[0]![2]).toBe("application/zip");
  });

  test("Export commits pending typing first", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    function Harness() {
      const [open, setOpen] = useState(false);
      return <><CharacterTab id={ids[0]!} /><button type="button" onClick={() => setOpen(true)}>Open export</button><ExportDialog ids={ids} open={open} onOpenChange={setOpen} /></>;
    }
    await renderWithWorkspace(ws, <Harness />);
    await screen.findByRole("textbox", { name: "Description" });
    typeCode("Description", "Typed just now.");
    await user.click(screen.getByRole("button", { name: "Open export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.description).toBe("Typed just now.");
  });

  test("the target defaults by format: V4 for JSON (V4 + V3.1 disabled), V4 + V3.1 for PNG and CHARX", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.addAsset(ids[0]!, { name: "main.png", bytes: new Uint8Array([1]), type: "icon" }); // PNG needs a main picture
    await ws.flush();
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/^1 card: Minimal/);
    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
    expect(within(dialog).getByLabelText("V4")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", true);
    await user.click(within(dialog).getByLabelText("PNG"));
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", false);
    await user.click(within(dialog).getByLabelText("CHARX"));
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("checked", true);
    await user.click(within(dialog).getByLabelText("JSON"));
    expect(within(dialog).getByLabelText("V4")).toHaveProperty("checked", true);
  });

  test("a lorebook-only selection can't choose V4 + V3.1", async () => {
    const { ws, ids } = await setup([["book.json", BOOK]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText("Lorebooks are written as JSON only.");
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", true);
    expect(within(dialog).getByLabelText("V3.1")).toHaveProperty("disabled", false);
  });

  test("V3.1 lists each card's down-conversion changes before Export; Drop makes them losses; the file is .v31.", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.edit(ids[0]!, [{ op: "add", path: "/data/content_warnings", value: ["violence"] }], "Add warning");
    await ws.flush(); // stored, so a read-only tab (which reloads before previewing) still sees it
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).queryByRole("region", { name: "Export changes" })).toBeNull();
    await user.click(within(dialog).getByLabelText("V3.1"));
    await waitFor(() => expect(within(dialog).getByText("/data/content_warnings").closest("li")!.textContent).toMatch(/^Kept/));
    expect(within(dialog).getByLabelText(/Keep it/)).toHaveProperty("checked", true);
    await user.click(within(dialog).getByLabelText("Drop it"));
    await waitFor(() => expect(within(dialog).getByText("/data/content_warnings").closest("li")!.textContent).toMatch(/^Loss/));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.v31.json");
    const written = JSON.parse(new TextDecoder().decode(bytes));
    expect(written.spec).toBe("chara_card_v3");
    expect(written.data.content_warnings).toBeUndefined();
    expect(written.data.extensions.ccedit?.v4).toBeUndefined();
  });

  test("a card with nothing V3.1 can't carry says so", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText("V3.1"));
    const changes = await within(dialog).findByRole("region", { name: "Changes for Minimal" });
    expect(await within(changes).findByText("Nothing changes.")).toBeTruthy();
  });

  test("an edit while the dialog is open refreshes the changes", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText("V3.1"));
    await within(dialog).findByText("Nothing changes.");
    await ws.edit(ids[0]!, [{ op: "add", path: "/data/content_warnings", value: ["gore"] }], "Add warning");
    await ws.flush();
    await waitFor(() => expect(within(dialog).getByText("/data/content_warnings").closest("li")!.textContent).toMatch(/^Kept/));
  });

  test("toggling provenance asks the preview again with the new setting", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    const spy = vi.spyOn(ws, "previewExport");
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText("V3.1"));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(ids[0], expect.objectContaining({ target: "v31", provenance: true })));
    await user.click(within(dialog).getByLabelText(/provenance/));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(ids[0], expect.objectContaining({ target: "v31", provenance: false })));
  });

  test("Export is disabled while the changes are being computed", async () => {
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const real = ws.previewExport.bind(ws);
    vi.spyOn(ws, "previewExport").mockImplementation(async (...a) => { await gate; return real(...a); });
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", true);
    release();
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
  });

  test("a removed asset's file is listed as a loss before a V4 export too", async () => {
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.addAsset(ids[0]!, { name: "smile.png", bytes: new Uint8Array([1]), type: "emotion" });
    await ws.removeAsset(ids[0]!, (((await ws.card(ids[0]!))!.card.data as { assets: unknown[] }).assets.length) - 1);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    const changes = await within(dialog).findByRole("region", { name: "Changes for Minimal" });
    expect(within(changes).getByText("embeded://assets/emotion/images/smile.png").closest("li")!.textContent).toMatch(/^Loss/);
  });

  /** A 1x1 PNG, so an embedded main icon is a picture the PNG writer takes. */
  const tinyPng = (): Uint8Array => {
    const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const raw = [0, 255, 0, 0, 255];
    let s1 = 1;
    let s2 = 0;
    for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
    const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
    return writeChunks([
      { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
      { type: "IDAT", data: idat },
      { type: "IEND", data: new Uint8Array() },
    ]);
  };

  test("a card with an embedded PNG main icon (no stored picture) exports as PNG", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.addAsset(ids[0]!, { name: "main.png", bytes: tinyPng(), type: "icon" });
    await ws.flush();
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
    await user.click(within(dialog).getByLabelText("PNG"));
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes, type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toMatch(/\.png$/);
    expect(type).toBe("image/png");
    expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(liftFile(bytes, name).doc.data).toMatchObject({ name: "Minimal" });
  });

  test("PNG chosen, then the picture goes away: the dialog falls back to JSON and says why", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.addAsset(ids[0]!, { name: "main.png", bytes: tinyPng(), type: "icon" });
    await ws.flush();
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
    await user.click(within(dialog).getByLabelText("PNG"));
    expect(within(dialog).getByLabelText("PNG")).toHaveProperty("checked", true);
    await ws.removeAsset(ids[0]!, (((await ws.card(ids[0]!))!.card.data as { assets: unknown[] }).assets.length) - 1);
    await within(dialog).findByText(/Add a main picture in Assets to export as PNG/);
    expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", true);
    expect(within(dialog).getByLabelText("JSON")).toHaveProperty("checked", true);
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(vi.mocked(download).mock.calls[0]![0]).toMatch(/\.json$/);
  });

  test("Export stays disabled until the embedded-icon check has settled", async () => {
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let entered!: () => void;
    const checking = new Promise<void>((r) => { entered = r; });
    const real = ws.card.bind(ws);
    vi.spyOn(ws, "card").mockImplementation(async (id) => { entered(); await gate; return real(id); });
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/^1 card: Minimal/);
    // The preview has no reason to wait for the check; Export does.
    // The check has started and is held at the gate, so the button is disabled for that reason.
    await checking;
    await act(async () => {});
    expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", true);
    release();
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
  });

  test("a failed reload in a read-only tab is tried again at the next change, not kept for the dialog's life", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    function Opener() {
      const [open, setOpen] = useState(false);
      return <><button type="button" onClick={() => setOpen(true)}>Open export</button><ExportDialog ids={ids} open={open} onOpenChange={setOpen} /></>;
    }
    const reload = vi.spyOn(ws, "reload");
    await renderReadOnly(ws, <Opener />);
    // The tab's own reloads are done (awaited, not slept on): count only what the dialog asks for.
    await waitFor(() => expect(reload).toHaveBeenCalled());
    await Promise.allSettled(reload.mock.results.map((r) => r.value));
    reload.mockClear();
    reload.mockRejectedValueOnce(new Error("storage busy"));
    await user.click(screen.getByRole("button", { name: "Open export" }));
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/^1 card: Minimal/);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await user.click(within(dialog).getByLabelText(/provenance/));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    // The second one worked: a third toggle does not reload again.
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Export" })).toHaveProperty("disabled", false));
    await user.click(within(dialog).getByLabelText(/provenance/));
    // The reload is asked for in the effect the toggle triggers; settle the preview it feeds, then count.
    await within(dialog).findByText(/^1 card: Minimal/);
    expect(reload).toHaveBeenCalledTimes(2);
  });

});
