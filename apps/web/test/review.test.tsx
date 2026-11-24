import { afterEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, v2Card } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

/** Selects the card, then shows the panel and the editor, as the app does. */
function Shell({ id }: { id: CardId }) {
  const s = useSelection();
  if (s.current === undefined) return <button type="button" onClick={() => s.selectCard(id)}>select</button>;
  return (<><ReviewPanel /><EditorTabs id={id} /></>);
}

async function setup() {
  const workspace = await openWorkspace();
  const card = v2Card();
  const book = (card.data as { character_book: { entries: { content: string }[] } }).character_book;
  book.entries[1]!.content = "@@depth 2\n\n@@role system\nThe tower."; // gives a mechanical change with two strings (§13.4 step 8 drops the empty line)
  const id = await importCard(workspace, card);
  await renderWithWorkspace(workspace, <Shell id={id} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "select" }));
  await screen.findByRole("region", { name: "Step tags-rating" });
  return { workspace, id, user };
}

const judgement = () => screen.getByRole("listitem", { name: /rating/i });

describe("Review panel", () => {
  test("changes are grouped by step; judgements open with before/after; the rest is collapsed", async () => {
    await setup();
    expect(screen.getByRole("region", { name: "Step label" })).toBeTruthy();
    const j = judgement();
    expect(within(j).getByText("⚑ Pending")).toBeTruthy();
    expect(within(j).getAllByText("(absent)")).toHaveLength(1);
    expect(within(j).getByText('"adult"')).toBeTruthy();
    const gather = screen.getByRole("region", { name: "Step lorebook.decorators-gather" });
    const details = gather.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector(".diff del")?.textContent).toMatch(/^\n+$/);
    expect(screen.getByText("1 judgement waits for a decision.")).toBeTruthy();
  });

  test("Accept marks it decided and leaves the card; Finish review is then enabled", async () => {
    const { workspace, id, user } = await setup();
    const finish = screen.getByRole<HTMLButtonElement>("button", { name: "Finish review" });
    expect(finish.disabled).toBe(true);
    await user.click(within(judgement()).getByRole("button", { name: "Accept" }));
    await within(judgement()).findByText("✓ Accepted");
    expect(await at(workspace, id, "/data/rating")).toBe("adult");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Finish review" }).disabled).toBe(false);
  });

  test("Reject applies alternatives[0]", async () => {
    const { workspace, id, user } = await setup();
    await user.click(within(judgement()).getByRole("button", { name: "Reject" }));
    await within(judgement()).findByText("↺ Rejected");
    expect(await at(workspace, id, "/data/rating")).toBeUndefined();
  });

  test("Edit offers presets and applies the typed JSON value", async () => {
    const { workspace, id, user } = await setup();
    await user.click(within(judgement()).getByRole("button", { name: "Edit" }));
    const presets = within(judgement()).getByRole("group", { name: "Presets" });
    expect(within(presets).getAllByRole("button").map((b) => b.textContent)).toEqual(["Current value"]);
    const box = within(judgement()).getByRole("textbox", { name: "Value (JSON)" });
    expect((box as HTMLTextAreaElement).value).toBe('"adult"');
    await user.clear(box);
    await user.type(box, "mature");
    await user.click(within(judgement()).getByRole("button", { name: "Apply" }));
    expect(within(judgement()).getByRole("alert").textContent).toMatch(/Not valid JSON/);
    await user.clear(box);
    await user.type(box, '"mature"');
    await user.click(within(judgement()).getByRole("button", { name: "Apply" }));
    await within(judgement()).findByText("✎ Edited");
    expect(await at(workspace, id, "/data/rating")).toBe("mature");
  });

  test("Accept all in this step", async () => {
    const { user } = await setup();
    await user.click(within(screen.getByRole("region", { name: "Step tags-rating" })).getByRole("button", { name: "Accept all in this step" }));
    await within(judgement()).findByText("✓ Accepted");
    expect(screen.getByText("Nothing waits for a decision.")).toBeTruthy();
  });

  test("losses have their own section with where each value was kept", async () => {
    await setup();
    const losses = screen.getByRole("region", { name: "Losses" });
    const item = within(losses).getByRole("listitem");
    expect(item.textContent).toContain("The entry's second keys were dropped");
    expect(item.querySelector(".kept")?.textContent).toBe("Kept in data.character_book.entries[0].extensions.ccedit.original under /secondary_keys");
  });

  test("clicking a change opens its field", async () => {
    const { user } = await setup();
    const losses = screen.getByRole("region", { name: "Losses" });
    await user.click(within(losses).getByRole("button", { name: "data.character_book.entries[0]" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Lorebook" }).getAttribute("aria-selected")).toBe("true"));
    await screen.findByRole("group", { name: "Entry 1" });
  });

  test("Export decisions downloads <base>.decisions.json; Finish review asks first and drops the sidecar", async () => {
    const { workspace, id, user } = await setup();
    URL.createObjectURL = vi.fn(() => "blob:decisions");
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    await user.click(screen.getByRole("button", { name: "Export decisions" }));
    await waitFor(() => expect(names).toEqual(["aria.decisions.json"]));

    await user.click(within(judgement()).getByRole("button", { name: "Accept" }));
    await within(judgement()).findByText("✓ Accepted");
    await user.click(screen.getByRole("button", { name: "Finish review" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("undo history is cleared");
    await user.click(within(dialog).getByRole("button", { name: "Export decisions and finish" }));
    await screen.findByText("The review of this card is finished. Its changes are part of the card now.");
    expect(names).toEqual(["aria.decisions.json", "aria.decisions.json"]);
    expect((await workspace.card(id))?.upgrade).toBeUndefined();
  });
});
