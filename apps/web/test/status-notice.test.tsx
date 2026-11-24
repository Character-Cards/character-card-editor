import { act, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CardId, Workspace, WorkspaceEvent } from "@ccedit/workspace";
import { StatusBar } from "../src/layout/StatusBar.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, v1Card } from "./helpers.tsx";

const REFUSED = "Undo skipped: the newest change is being undone by another undo.";

function Pick({ a, b }: { a: CardId; b: CardId }) {
  const { selectCard } = useSelection();
  return <><button type="button" onClick={() => selectCard(a)}>pick a</button><button type="button" onClick={() => selectCard(b)}>pick b</button></>;
}

/** The workspace's listeners, so a test can emit an event the way the workspace does. */
function emitter(ws: Workspace): (e: WorkspaceEvent) => void {
  const listeners: ((e: WorkspaceEvent) => void)[] = [];
  const on = ws.on.bind(ws);
  vi.spyOn(ws, "on").mockImplementation((l) => { listeners.push(l); return on(l); });
  return (e) => act(() => { for (const l of listeners) l(e); });
}

describe("the status bar's notice", () => {
  afterEach(() => vi.restoreAllMocks());

  test("the live region is there before any notice, and its text changes when one arrives", async () => {
    const ws = await openWorkspace();
    const a = await importCard(ws, v1Card("Amy"), "a.json");
    const emit = emitter(ws);
    await renderWithWorkspace(ws, <><Pick a={a} b={a} /><StatusBar /></>);
    act(() => screen.getByRole("button", { name: "pick a" }).click());
    const region = screen.getByTestId("status-notice");
    expect(region.getAttribute("aria-live")).toBe("polite");
    expect(region.textContent).toBe("");
    emit({ type: "notice", id: a, message: REFUSED });
    expect(screen.getByTestId("status-notice")).toBe(region);
    expect(region.textContent).toBe(REFUSED);
  });

  test("the notice clears at that card's next change or save, not at another card's", async () => {
    const ws = await openWorkspace();
    const a = await importCard(ws, v1Card("Amy"), "a.json");
    const b = await importCard(ws, v1Card("Bob"), "b.json");
    const emit = emitter(ws);
    await renderWithWorkspace(ws, <><Pick a={a} b={b} /><StatusBar /></>);
    act(() => screen.getByRole("button", { name: "pick a" }).click());
    const region = screen.getByTestId("status-notice");
    emit({ type: "notice", id: a, message: REFUSED });
    emit({ type: "cardChanged", id: b });
    emit({ type: "saveState", id: b, state: "saved" });
    expect(region.textContent).toBe(REFUSED);
    emit({ type: "cardChanged", id: a });
    expect(region.textContent).toBe("");
    emit({ type: "notice", id: a, message: REFUSED });
    emit({ type: "saveState", id: a, state: "saved" });
    expect(region.textContent).toBe("");
  });

  test("shows a notice for the selected card, not one for another card, and clears it when the selection changes", async () => {
    const ws = await openWorkspace();
    const a = await importCard(ws, v1Card("Amy"), "a.json");
    const b = await importCard(ws, v1Card("Bob"), "b.json");
    const emit = emitter(ws);
    await renderWithWorkspace(ws, <><Pick a={a} b={b} /><StatusBar /></>);
    act(() => screen.getByRole("button", { name: "pick a" }).click());
    emit({ type: "notice", id: b, message: "for Bob" });
    expect(screen.queryByText("for Bob")).toBeNull();
    emit({ type: "notice", id: a, message: REFUSED });
    expect(screen.getByTestId("status-notice").textContent).toBe(REFUSED);
    act(() => screen.getByRole("button", { name: "pick b" }).click());
    expect(screen.queryByText(REFUSED)).toBeNull();
  });
});
