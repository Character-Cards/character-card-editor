import { describe, expect, test, vi } from "vitest";
import { useEffect } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { decisionKey, type CardId, type Workspace } from "@ccedit/workspace";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v2Card } from "./helpers.tsx";

/** Selects card `id`, then shows the Review panel, as the app does. */
function Selected({ id }: { id: CardId }) {
  const selection = useSelection();
  useEffect(() => { if (selection.current !== id) selection.selectCard(id); }, [selection, id]);
  return selection.current === id ? <ReviewPanel /> : null;
}

/** A decisions file that rejects card `id`'s tags-rating judgement, plus `extra` decisions that match nothing. */
async function rejectFile(ws: Workspace, id: CardId, extra = 0): Promise<File> {
  const change = (await ws.card(id))!.upgrade!.report.changes.find((c) => c.kind === "judgement")!;
  const decisions: Record<string, unknown> = { [decisionKey(change)]: { kind: "reject" } };
  for (let i = 0; i < extra; i++) decisions[`no-such-step:/data/nothing-${i}:null`] = { kind: "accept" };
  return new File([encode({ tool: "ccedit", version: 1, decisions }) as Uint8Array<ArrayBuffer>], "aria.decisions.json", { type: "application/json" });
}

async function setup() {
  const workspace = await openWorkspace();
  const aria = await importCard(workspace, v2Card(), "aria.json");
  const bob = await importCard(workspace, v2Card({ name: "Bob" }), "bob.json");
  await workspace.createBlank("card"); // skipped by "every imported card"
  await renderWithWorkspace(workspace, <Selected id={aria} />);
  await screen.findByRole("region", { name: "Step tags-rating" });
  return { workspace, aria, bob, user: userEvent.setup() };
}

const pending = async (ws: Workspace, id: CardId) => (await ws.card(id))!.upgrade!.pending.length;

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Apply decisions file…" }));
  return screen.findByRole("dialog", { name: "Apply a decisions file" });
}

describe("Apply decisions file (§3.5)", () => {
  test("this card: only its pending judgement is decided, as one undo step, and the summary says what matched", async () => {
    const { workspace, aria, bob, user } = await setup();
    const file = await rejectFile(workspace, aria, 1);
    const dialog = await openDialog(user);
    expect(within(dialog).getByLabelText<HTMLInputElement>("This card").checked).toBe(true);
    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 2 decisions to 1 card; 1 didn't match.");
    expect(await pending(workspace, aria)).toBe(0);
    expect(await pending(workspace, bob)).toBe(1);
    expect(workspace.canUndo(aria)).toBe(true);
    await workspace.undo(aria);
    expect(await pending(workspace, aria)).toBe(1);
    expect(workspace.canUndo(aria)).toBe(false);
  });

  test("every imported card", async () => {
    const { workspace, aria, bob, user } = await setup();
    const file = await rejectFile(workspace, aria);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByLabelText("Every imported card"));
    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 1 decision to 2 cards; 0 didn't match.");
    expect(await pending(workspace, aria)).toBe(0);
    expect(await pending(workspace, bob)).toBe(0);
  });

  test.each([
    ["not JSON", "{ nope", "the file is not JSON"],
    ["another version", JSON.stringify({ tool: "ccedit", version: 2, decisions: {} }), "decisions file version 2 is not 1"],
  ])("a file that is %s is refused with the reason; nothing changes", async (_, text, reason) => {
    const { workspace, aria, user } = await setup();
    const dialog = await openDialog(user);
    await user.upload(within(dialog).getByLabelText("Decisions file"), new File([text], "bad.json", { type: "application/json" }));
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(`This decisions file can't be used: ${reason}. Nothing was changed.`);
    expect(within(dialog).queryByRole("status")).toBeNull();
    expect(await pending(workspace, aria)).toBe(1);
    expect(workspace.canUndo(aria)).toBe(false);
  });

  test("cards whose apply failed are named in the summary (the others went on)", async () => {
    const { workspace, aria, bob, user } = await setup();
    const file = await rejectFile(workspace, aria);
    vi.spyOn(workspace, "applyDecisionsFile").mockResolvedValue({ applied: 1, total: 1, cards: 1, unmatched: 0, failed: [bob] });
    const dialog = await openDialog(user);
    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 1 decision to 1 card; 0 didn't match. Couldn't change 1 card(s): Bob.");
  });

  test("an apply that fails leaves the dialog usable: the reason is shown and Apply works again", async () => {
    const { workspace, aria, user } = await setup();
    const file = await rejectFile(workspace, aria);
    const dialog = await openDialog(user);
    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
    const apply = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Apply" });
    vi.spyOn(workspace, "applyDecisionsFile").mockRejectedValueOnce(new Error("The disk is full."));
    await user.click(apply);
    expect((await within(dialog).findByRole("alert")).textContent).toBe("The disk is full.");
    expect(apply.disabled).toBe(false);
    await user.click(apply);
    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 1 decision to 1 card; 0 didn't match.");
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  test("Apply is disabled until a file is chosen", async () => {
    const { user } = await setup();
    const dialog = await openDialog(user);
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Apply" }).disabled).toBe(true);
  });

  test("read-only: Apply decisions file… is disabled", async () => {
    const workspace = await openWorkspace();
    const aria = await importCard(workspace, v2Card(), "aria.json");
    await renderReadOnly(workspace, <Selected id={aria} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply decisions file…" }).disabled).toBe(true));
  });
});
