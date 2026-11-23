import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Diagnostic } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { ProblemsPanel, sortDiagnostics } from "../src/panels/ProblemsPanel.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, v2Card } from "./helpers.tsx";

/** v2Card without its "nsfw" tag, so the import leaves no judgement pending. */
const settled = () => v2Card({ tags: ["fantasy"] });

function Shell({ id }: { id: CardId }) {
  const s = useSelection();
  if (s.current === undefined) return <button type="button" onClick={() => s.selectCard(id)}>select</button>;
  return (<><ProblemsPanel /><EditorTabs id={id} /></>);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Problems panel", () => {
  test("sorted by severity, then path", () => {
    const d = (severity: Diagnostic["severity"], path: string): Diagnostic => ({ rule: "r", severity, path, message: path });
    expect(sortDiagnostics([d("info", "/a"), d("error", "/data/x/10"), d("warning", "/b"), d("error", "/data/x/9")]).map((x) => `${x.severity} ${x.path}`))
      .toEqual(["error /data/x/9", "error /data/x/10", "warning /b", "info /a"]);
  });

  test("diagnostics refresh about 300 ms after an edit; Quick fix applies the rule's fix as an edit", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, settled());
    await renderWithWorkspace(workspace, <Shell id={id} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    await screen.findByText("No problems found.");

    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/1/id", value: 1 }], "Duplicate an id");
    await sleep(100);
    expect(screen.queryByRole("list", { name: "Problems" })).toBeNull(); // not yet: the panel waits for edits to stop
    const list = await screen.findByRole("list", { name: "Problems" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('The id "1" is used by 2 entries.');
    expect(screen.getByText("2 errors, 0 warnings, 0 notes")).toBeTruthy();

    await user.click(within(items[1]!).getByRole("button", { name: "Quick fix" }));
    await screen.findByText("No problems found.");
    expect(workspace.canUndo(id)).toBe(true);
  });

  test("a judgement awaiting a decision is a warning until it is decided", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card()); // "nsfw" leaves tags-rating pending
    await renderWithWorkspace(workspace, <Shell id={id} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    const list = await screen.findByRole("list", { name: "Problems" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("An upgrade judgement still awaits a decision (tags-rating:/data/rating)"),
    ]);
    expect(screen.getByText("0 errors, 1 warning, 0 notes")).toBeTruthy();
    expect((await workspace.summaries())[0]!.errors).toBe(0);
    await workspace.accept(id, "tags-rating:/data/rating");
    await screen.findByText("No problems found.");
  });

  test("a diagnostic links to its field", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, settled());
    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/1/id", value: 1 }], "Duplicate an id");
    await renderWithWorkspace(workspace, <Shell id={id} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    const list = await screen.findByRole("list", { name: "Problems" });
    await user.click(within(list).getByRole("button", { name: "data.character_book.entries[1].id" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Lorebook" }).getAttribute("aria-selected")).toBe("true"));
    expect((await screen.findByRole("group", { name: "Entry 1" })).dataset.path).toBe("/data/character_book/entries/1");
  });
});
