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

  describe("how long it stays", () => {
    const setup = async () => {
      const ws = await openWorkspace();
      const a = await importCard(ws, v1Card("Amy"), "a.json");
      const b = await importCard(ws, v1Card("Bob"), "b.json");
      const emit = emitter(ws);
      await renderWithWorkspace(ws, <><Pick a={a} b={b} /><StatusBar /></>);
      act(() => screen.getByRole("button", { name: "pick a" }).click());
      vi.useFakeTimers();
      return { a, b, emit, region: screen.getByTestId("status-notice") };
    };
    afterEach(() => vi.useRealTimers());
    const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

    test("a cardChanged and saveState right after it (the other undo running) do not clear it", async () => {
      const { a, emit, region } = await setup();
      emit({ type: "notice", id: a, message: REFUSED });
      emit({ type: "cardChanged", id: a });
      emit({ type: "saveState", id: a, state: "pending" });
      emit({ type: "saveState", id: a, state: "saved" });
      expect(region.textContent).toBe(REFUSED);
    });

    test("it is gone after 8 seconds, and a second notice restarts the 8 seconds", async () => {
      const { a, emit, region } = await setup();
      emit({ type: "notice", id: a, message: REFUSED });
      wait(7_999);
      expect(region.textContent).toBe(REFUSED);
      wait(1);
      expect(region.textContent).toBe("");
      emit({ type: "notice", id: a, message: REFUSED });
      wait(5_000);
      emit({ type: "notice", id: a, message: "again" });
      wait(5_000);
      expect(region.textContent).toBe("again");
      wait(3_000);
      expect(region.textContent).toBe("");
    });

    test("another card's notice neither clears nor restarts the shown one", async () => {
      const { a, b, emit, region } = await setup();
      emit({ type: "notice", id: a, message: REFUSED });
      wait(5_000);
      emit({ type: "notice", id: b, message: "for Bob" });
      expect(region.textContent).toBe(REFUSED);
      wait(2_999);
      expect(region.textContent).toBe(REFUSED);
      wait(1);
      expect(region.textContent).toBe("");
    });

    test("switching to the other card shows its notice if it has not expired, and not after", async () => {
      const { a, b, emit, region } = await setup();
      emit({ type: "notice", id: b, message: "for Bob" });
      wait(3_000);
      act(() => screen.getByRole("button", { name: "pick b" }).click());
      expect(region.textContent).toBe("for Bob");
      wait(4_999);
      expect(region.textContent).toBe("for Bob");
      wait(1);
      expect(region.textContent).toBe("");
      emit({ type: "notice", id: a, message: REFUSED });
      wait(8_000);
      act(() => screen.getByRole("button", { name: "pick a" }).click());
      expect(region.textContent).toBe("");
    });

    test("selecting another card clears it", async () => {
      const { a, b, emit, region } = await setup();
      emit({ type: "notice", id: a, message: REFUSED });
      act(() => screen.getByRole("button", { name: "pick b" }).click());
      expect(region.textContent).toBe("");
      act(() => screen.getByRole("button", { name: "pick a" }).click());
      expect(region.textContent).toBe("");
      emit({ type: "notice", id: b, message: "for Bob" });
      expect(region.textContent).toBe("");
    });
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
