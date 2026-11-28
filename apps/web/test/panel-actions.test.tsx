import { afterEach, describe, expect, test, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { ProblemsPanel } from "../src/panels/ProblemsPanel.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { WorkspaceProvider, useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, testLock, typeCode, v2Card } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

function Shell({ id, panel }: { id: CardId; panel: "review" | "problems" }) {
  const s = useSelection();
  if (s.current === undefined) return <button type="button" onClick={() => s.selectCard(id)}>select</button>;
  return (<>{panel === "review" ? <ReviewPanel /> : <ProblemsPanel />}<EditorTabs id={id} /></>);
}

const judgement = () => screen.getByRole("listitem", { name: /rating/i });

async function setup(panel: "review" | "problems", card = v2Card()) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, card);
  await renderWithWorkspace(workspace, <Shell id={id} panel={panel} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "select" }));
  return { workspace, id, user };
}

describe("Review actions", () => {
  test("Accept first commits pending typing", async () => {
    const { workspace, id, user } = await setup("review");
    await screen.findByRole("region", { name: "Step tags-rating" });
    typeCode("Description", "Typed before accepting");
    await user.click(within(judgement()).getByRole("button", { name: "Accept" }));
    await within(judgement()).findByText("✓ Accepted");
    expect(await at(workspace, id, "/data/description")).toBe("Typed before accepting");
  }, 20_000);

  test("Edit commits pending typing at once, before its draft is filled", async () => {
    const { workspace, id, user } = await setup("review");
    await screen.findByRole("region", { name: "Step tags-rating" });
    typeCode("Description", "Typed before editing");
    await user.click(within(judgement()).getByRole("button", { name: "Edit" }));
    // well inside the 500 ms typing debounce: only a flush can have saved it
    await waitFor(async () => expect(await at(workspace, id, "/data/description")).toBe("Typed before editing"), { timeout: 300 });
    expect((within(judgement()).getByRole("textbox", { name: "Value (JSON)" }) as HTMLTextAreaElement).value).toBe('"adult"');
  });

  test("a failed action is shown, not thrown", async () => {
    const { workspace, user } = await setup("review");
    await screen.findByRole("region", { name: "Step tags-rating" });
    vi.spyOn(workspace, "accept").mockRejectedValue(new Error("The disk is full."));
    await user.click(within(judgement()).getByRole("button", { name: "Accept" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
  });

  test("the buttons are disabled while another tab edits", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    const name = `ccedit-lock-panels-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={workspace} lock={mine}><Shell id={id} panel="review" /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await userEvent.click(screen.getByRole("button", { name: "select" }));
    await screen.findByRole("region", { name: "Step tags-rating" });
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    for (const n of ["Accept", "Reject", "Edit", "Accept all in this step"]) {
      expect(screen.getAllByRole<HTMLButtonElement>("button", { name: n }).every((b) => b.disabled)).toBe(true);
    }
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Finish review" }).disabled).toBe(true);
  });
});

describe("Problems actions", () => {
  const duplicate = [{ op: "replace" as const, path: "/data/character_book/entries/1/id", value: 1 }];

  test("Quick fix first commits pending typing and builds the fix from the fresh card", async () => {
    const { workspace, id, user } = await setup("problems", v2Card({ tags: ["fantasy"] }));
    await screen.findByText("No problems found.");
    await workspace.edit(id, duplicate, "Duplicate an id");
    const list = await screen.findByRole("list", { name: "Problems" });
    typeCode("Description", "Typed before the fix");
    await user.click(within(within(list).getAllByRole("listitem")[1]!).getByRole("button", { name: "Quick fix" }));
    await screen.findByText("No problems found.");
    expect(await at(workspace, id, "/data/description")).toBe("Typed before the fix");
  });

  test("a failed Quick fix is shown", async () => {
    const { workspace, id, user } = await setup("problems", v2Card({ tags: ["fantasy"] }));
    await workspace.edit(id, duplicate, "Duplicate an id");
    const list = await screen.findByRole("list", { name: "Problems" });
    vi.spyOn(workspace, "edit").mockRejectedValue(new Error("Could not save."));
    await user.click(within(within(list).getAllByRole("listitem")[1]!).getByRole("button", { name: "Quick fix" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not save.");
  });

  test("switching cards shows Checking… until the new card's result, never the old card's problems", async () => {
    const workspace = await openWorkspace();
    const a = await importCard(workspace, v2Card({ tags: ["fantasy"] }), "a.json");
    const b = await importCard(workspace, v2Card({ name: "Bea", tags: ["fantasy"] }), "b.json");
    await workspace.edit(a, duplicate, "Duplicate an id");
    function Switch() {
      const s = useSelection();
      return (<><button type="button" onClick={() => s.selectCard(a)}>card a</button><button type="button" onClick={() => s.selectCard(b)}>card b</button><ProblemsPanel /></>);
    }
    await renderWithWorkspace(workspace, <Switch />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "card a" }));
    await screen.findByRole("list", { name: "Problems" });
    await user.click(screen.getByRole("button", { name: "card b" }));
    expect(screen.queryByRole("list", { name: "Problems" })).toBeNull();
    expect(screen.queryByText(/The id "1" is used/)).toBeNull();
    await screen.findByText("No problems found.");
  });
});
