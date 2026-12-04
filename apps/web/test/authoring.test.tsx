import { beforeEach, describe, expect, test, vi } from "vitest";
import { useEffect, type ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { liftFile, validate, type JsonObject } from "@ccedit/core";
import { ExtractError, type CardId, type Workspace } from "@ccedit/workspace";
import { App } from "../src/App.tsx";
import { download } from "../src/download.ts";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { EXTRACT_BLOCKER_MESSAGE } from "../src/editor/lorebook/book.ts";
import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { CardList } from "../src/list/CardList.tsx";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, testLock, v2Card, v4Card } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

beforeEach(() => vi.mocked(download).mockClear());

/** A valid 1×1 PNG. */
const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

async function app() {
  const workspace = await openWorkspace();
  const user = userEvent.setup();
  render(<App workspace={workspace} lock={testLock()} />);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "New" }).disabled).toBe(false));
  return { workspace, user };
}

const cards = () => screen.getByRole("list", { name: "Cards" });
const editorTabs = () => screen.getByRole("tablist", { name: "Editor tabs" });
const tabNames = (list: HTMLElement) => within(list).getAllByRole("tab").map((t) => t.textContent);
const selectedTab = () => within(editorTabs()).getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.textContent;

describe("New menu", () => {
  test("Blank card: a new card, badged \"new\", opens on the Character tab without Original or Review", async () => {
    const { workspace, user } = await app();
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByRole("menuitem", { name: "Blank card" }));
    await waitFor(() => expect(within(cards()).getByText("new")).toBeTruthy());
    const [summary] = await workspace.summaries();
    expect(summary).toMatchObject({ kind: "card", origin: "new", form: "v4", hasImage: false });
    expect(within(cards()).getByRole("button", { current: true })).toBeTruthy();
    await waitFor(() => expect(selectedTab()).toBe("Character"));
    expect(tabNames(editorTabs())).not.toContain("Original");
    expect(tabNames(screen.getByRole("tablist", { name: "Side panel" }))).toEqual(["Problems"]);
    expect(await workspace.original(summary!.id).catch((e: Error) => e.name)).toBe("NoOriginalError");
  });

  test("Blank lorebook: badged \"new\", opens on the Lorebook tab", async () => {
    const { workspace, user } = await app();
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByRole("menuitem", { name: "Blank lorebook" }));
    await waitFor(() => expect(within(cards()).getByText("new")).toBeTruthy());
    expect(within(cards()).getByText(/· lorebook/)).toBeTruthy();
    expect((await workspace.summaries())[0]).toMatchObject({ kind: "lorebook", origin: "new", form: "lorebook-v4" });
    await waitFor(() => expect(selectedTab()).toBe("Lorebook"));
    expect(tabNames(editorTabs())).toEqual(["Lorebook", "Raw JSON"]);
  });

  test("a failure to create is shown in the list", async () => {
    const { workspace, user } = await app();
    vi.spyOn(workspace, "createBlank").mockRejectedValue(new Error("The disk is full."));
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByRole("menuitem", { name: "Blank card" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full.");
    expect(await workspace.summaries()).toEqual([]);
  });

  test("read-only: New is disabled", async () => {
    const workspace = await openWorkspace();
    await renderReadOnly(workspace, <CardList />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "New" }).disabled).toBe(true));
  });

  test("an imported card keeps its source form, Original tab and Review panel", async () => {
    const { workspace, user } = await app();
    await importCard(workspace, v2Card(), "aria.json");
    await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
    expect(within(cards()).getByText("v2 → V4")).toBeTruthy();
    await waitFor(() => expect(tabNames(editorTabs())).toContain("Original"));
    expect(tabNames(screen.getByRole("tablist", { name: "Side panel" }))).toEqual(["Review", "Problems"]);
  });
});

describe("the Extract blockers' sentences", () => {
  test("a static map says what workspace ExtractError says", () => {
    for (const reason of ["no-book", "no-entries"] as const) expect(EXTRACT_BLOCKER_MESSAGE[reason]).toBe(new ExtractError(reason).message);
  });
});

describe("Extract as standalone lorebook", () => {
  test("copies the card's book as a new lorebook, badged \"extracted\", opened on its Lorebook tab; the card is unchanged", async () => {
    const { workspace, user } = await app();
    const source = await importCard(workspace, v2Card(), "aria.json");
    const before = (await workspace.card(source))!.card;
    await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
    await user.click(await screen.findByRole("tab", { name: "Lorebook" }));
    await user.click(await screen.findByRole("button", { name: "Extract as standalone lorebook" }));
    await waitFor(() => expect(within(cards()).getByText("extracted")).toBeTruthy());
    const book = (await workspace.summaries()).find((s) => s.origin === "extracted")!;
    expect(book).toMatchObject({ kind: "lorebook", name: "Aria lorebook", form: "lorebook-v4" });
    await waitFor(() => expect(within(cards()).getByRole("button", { current: true }).textContent).toContain("Aria lorebook"));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Book name" }).value).toBe("Aria lorebook");
    expect(screen.getByText("Extracted from Aria.")).toBeTruthy();
    const record = (await workspace.card(book.id))!;
    expect((record.card.data as JsonObject).entries).toEqual(((before.data as JsonObject).character_book as JsonObject).entries);
    expect((await workspace.card(source))!.card).toEqual(before);
    expect(workspace.canUndo(source)).toBe(false);
  });

  test("a book name still being typed is committed before Extract copies the book", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card(), "aria.json");
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    const name = await screen.findByRole<HTMLInputElement>("textbox", { name: "Book name" });
    fireEvent.change(name, { target: { value: "Typed just now" } });
    // fireEvent.click moves no focus, so the field is not blurred: only the flush before Extract can commit it.
    fireEvent.click(screen.getByRole("button", { name: "Extract as standalone lorebook" }));
    await waitFor(async () => expect((await workspace.summaries()).some((s) => s.origin === "extracted")).toBe(true));
    const book = (await workspace.summaries()).find((s) => s.origin === "extracted")!;
    expect(book.name).toBe("Typed just now");
  });

  test("disabled with the reason when the card has no book, or a book without entries", async () => {
    const workspace = await openWorkspace();
    const none = await importCard(workspace, v4Card({ name: "Bookless" }), "none.json");
    const empty = await importCard(workspace, v4Card({ name: "Empty", character_book: { extensions: {}, entries: [] } }), "empty.json");
    const { unmount } = await renderWithWorkspace(workspace, <LorebookTab id={none} />);
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Extract as standalone lorebook" });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe("This card has no lorebook to extract.");
    unmount();
    await renderWithWorkspace(workspace, <LorebookTab id={empty} />);
    const again = await screen.findByRole<HTMLButtonElement>("button", { name: "Extract as standalone lorebook" });
    expect(again.disabled).toBe(true);
    expect(screen.getByText("This card's lorebook has no entries to extract.")).toBeTruthy();
  });

  test("a lorebook file has no Extract", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, { spec: "lorebook_v3", data: { entries: [{ keys: ["a"], content: "A", enabled: true, insertion_order: 0, extensions: {} }], extensions: {} } }, "book.json");
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    await screen.findByRole("textbox", { name: "Book name" });
    expect(screen.queryByRole("button", { name: "Extract as standalone lorebook" })).toBeNull();
  });

  test("read-only: Extract is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card(), "aria.json");
    await renderReadOnly(workspace, <LorebookTab id={id} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Extract as standalone lorebook" }).disabled).toBe(true));
  });

  test("a failure is shown", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card(), "aria.json");
    vi.spyOn(workspace, "extractLorebook").mockRejectedValue(new Error("The disk is full."));
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Extract as standalone lorebook" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    expect(await workspace.summaries()).toHaveLength(1);
  });
});

describe("a record without an original", () => {
  test("EditorTabs has no Original tab; the Review panel never asks for the original", async () => {
    const workspace = await openWorkspace();
    const id = await workspace.createBlank("card");
    const original = vi.spyOn(workspace, "original");
    await renderWithWorkspace(workspace, <><EditorTabs id={id} /><ReviewSelected id={id} /></>);
    await waitFor(() => expect(tabNames(editorTabs())).toEqual(
      ["Character", "Greetings", "Lorebook", "Assets", "Scripts", "Variables", "Locales", "Meta & rating", "Picture", "Voice", "Raw JSON"]));
    expect(await screen.findByText("This card was made in the editor, so there is no upgrade to review.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Export decisions" })).toBeNull();
    expect(original).not.toHaveBeenCalled();
  });
});

/** ReviewPanel shows the selected card: select `id` first. */
function ReviewSelected({ id }: { id: CardId }) {
  return <Selected id={id}><ReviewPanel /></Selected>;
}

function Selected({ id, children }: { id: CardId; children: ReactNode }) {
  const selection = useSelection();
  useEffect(() => { if (selection.current !== id) selection.selectCard(id); }, [selection, id]);
  return <>{children}</>;
}

describe("PNG export needs a main picture", () => {
  async function dialog(workspace: Workspace, ids: CardId[]) {
    await renderWithWorkspace(workspace, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const found = await screen.findByRole("dialog", { name: "Export cards" });
    await waitFor(() => expect(within(found).getByRole<HTMLButtonElement>("button", { name: "Export" }).disabled).toBe(false));
    return found;
  }

  test("a blank card: PNG disabled with the reason, JSON V4 chosen; the export is named untitled.v4.json", async () => {
    const workspace = await openWorkspace();
    const id = await workspace.createBlank("card");
    const d = await dialog(workspace, [id]);
    const png = within(d).getByLabelText<HTMLInputElement>("PNG");
    expect(png.disabled).toBe(true);
    expect(within(d).getByText("Add a main picture in Assets to export as PNG.")).toBeTruthy();
    expect(within(d).getByLabelText<HTMLInputElement>("JSON").checked).toBe(true);
    expect(within(d).getByLabelText<HTMLInputElement>("V4").checked).toBe(true);
    expect(within(d).getByLabelText<HTMLInputElement>("CHARX").disabled).toBe(false);
    await userEvent.setup().click(within(d).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("untitled.v4.json");
    const written = JSON.parse(new TextDecoder().decode(bytes)) as JsonObject;
    expect(((written.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { origin: "new", form: "v4" } });
  });

  test("an imported JSON card without a picture: PNG disabled too", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    const d = await dialog(workspace, [id]);
    expect(within(d).getByLabelText<HTMLInputElement>("PNG").disabled).toBe(true);
    expect(within(d).getByText("Add a main picture in Assets to export as PNG.")).toBeTruthy();
  });

  test("an embedded main icon counts as the main picture (a CHARX card's)", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ assets: [{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }] }), "vee.json");
    const d = await dialog(workspace, [id]);
    await waitFor(() => expect(within(d).getByLabelText<HTMLInputElement>("PNG").disabled).toBe(false));
    expect(within(d).queryByText(/Add a main picture/)).toBeNull();
  });

  test("after a picture is added to a blank card, PNG exports and reads back", async () => {
    const workspace = await openWorkspace();
    const id = await workspace.createBlank("card");
    await workspace.edit(id, [{ op: "replace", path: "/data/name", value: "Sir Reginald / the 3rd" }], "Name");
    await workspace.replaceAssetFile(id, 0, PIXEL);
    await workspace.flush(); // stored: the dialog may re-read the store while the lock settles
    const d = await dialog(workspace, [id]);
    const user = userEvent.setup();
    await user.click(within(d).getByLabelText("PNG"));
    await user.click(within(d).getByLabelText("V4"));
    await user.click(within(d).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("Sir-Reginald-the-3rd.v4.png");
    const lifted = liftFile(bytes, name);
    expect((lifted.doc.data as JsonObject).name).toBe("Sir Reginald / the 3rd");
    expect(validate(lifted.doc, "card").filter((x) => x.severity === "error")).toEqual([]);
  });

  test("several cards: PNG is disabled while any card lacks a picture, naming it", async () => {
    const workspace = await openWorkspace();
    const a = await workspace.createBlank("card");
    await workspace.replaceAssetFile(a, 0, PIXEL);
    await workspace.flush();
    const b = await importCard(workspace, v4Card({ name: "Bare" }), "bare.json");
    const d = await dialog(workspace, [a, b]);
    expect(within(d).getByLabelText<HTMLInputElement>("PNG").disabled).toBe(true);
    expect(within(d).getByText("Add a main picture in Assets to export as PNG (none yet: Bare).")).toBeTruthy();
  });
});
