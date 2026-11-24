import { describe, expect, test, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import { MemoryStore, Workspace, type CardId, type CardRecord } from "@ccedit/workspace";
import { ScriptsTab } from "../src/editor/ScriptsTab.tsx";
import { carryKeys, rekey, type Keyed } from "../src/editor/scriptKeys.ts";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { PatternTester, PatternTesterContext } from "../src/scripts/PatternTester.tsx";
import type { PatternTester as Tester } from "../src/scripts/testPattern.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const script = (name: string) => ({ name, find: "/a/g", replace: "b", targets: ["ai_output"], mode: "display" });

describe("script panes keep their state with the script (§3.2.1)", () => {
  test("rekey: a pure step from the last keys to the new texts; an unchanged list is the same object; new keys count on", () => {
    const start: Keyed = Object.freeze({ texts: Object.freeze(["a", "b"]) as string[], keys: Object.freeze(["script-1", "script-2"]) as string[], next: 2 });
    expect(rekey(start, ["a", "b"])).toBe(start);
    const moved = rekey(start, ["b", "a", "c"]);
    expect(moved).toEqual({ texts: ["b", "a", "c"], keys: ["script-2", "script-1", "script-3"], next: 3 });
    // Nothing of the input is written, and asking again gives the same answer.
    expect(start).toEqual({ texts: ["a", "b"], keys: ["script-1", "script-2"], next: 2 });
    expect(rekey(start, ["b", "a", "c"])).toEqual(moved);
    expect(rekey(moved, ["b"])).toEqual({ texts: ["b"], keys: ["script-2"], next: 3 });
  });

  test("carryKeys: equal items keep their keys wherever they move; an item edited in place keeps its position's key", () => {
    let n = 0;
    const fresh = () => `k${++n}`;
    expect(carryKeys(["a", "b", "c"], ["1", "2", "3"], ["c", "a", "b"], fresh)).toEqual(["3", "1", "2"]);
    expect(carryKeys(["a", "b", "c"], ["1", "2", "3"], ["a", "c"], fresh)).toEqual(["1", "3"]);
    expect(carryKeys(["a", "b", "c"], ["1", "2", "3"], ["a", "B", "c"], fresh)).toEqual(["1", "2", "3"]);
    expect(carryKeys(["a", "a"], ["1", "2"], ["a", "a", "d"], fresh)).toEqual(["1", "2", "k1"]);
    expect(carryKeys([], [], ["x"], fresh)).toEqual(["k2"]);
  });

  test("Move up takes the open Test panel and its sample text along", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ scripts: [script("One"), script("Two")] }), "vee.json");
    await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
    const user = userEvent.setup();
    const two = await screen.findByRole("group", { name: "Two" });
    await user.click(within(two).getByRole("button", { name: "Test" }));
    await user.type(within(two).getByLabelText("Sample text"), "aaa");
    await user.click(within(two).getByRole("button", { name: "Move up" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/name")).toBe("Two"));
    await waitFor(() => expect(screen.getAllByRole("group").filter((g) => g.classList.contains("script-pane")).map((g) => g.getAttribute("aria-label"))).toEqual(["Two", "One"]));
    const moved = screen.getByRole("group", { name: "Two" });
    expect(within(moved).getByRole("button", { name: "Test" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(moved).getByRole("region", { name: "Test Two" })).toBeTruthy();
    expect(within(moved).getByLabelText<HTMLTextAreaElement>("Sample text").value).toBe("aaa");
    const other = screen.getByRole("group", { name: "One" });
    expect(within(other).getByRole("button", { name: "Test" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(other).queryByRole("region", { name: "Test One" })).toBeNull();
    expect(within(other).getByLabelText<HTMLTextAreaElement>("Sample text", { selector: "textarea" }).value).toBe("");
  });
});

describe("the pattern panel shows one truncation notice (§3.2.2)", () => {
  const answer = (truncated: boolean, matchesTruncated: boolean): Tester => ({
    test: async () => ({ ok: true, output: "b", truncated, outputTruncated: false, matchesTruncated, matches: [{ index: 0, text: "a", groups: [], truncated: false }] }),
    dispose: () => {},
  });
  test.each([[true, true], [true, false], [false, true]])("truncated %s, reply budget ran out %s", async (truncated, matchesTruncated) => {
    render(<PatternTesterContext value={answer(truncated, matchesTruncated)}><PatternTester pattern="a" flags="g" replacement="b" /></PatternTesterContext>);
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    const result = await screen.findByRole("status", { name: "Test result" });
    expect(within(result).getAllByText(/only the first are listed|not shown/)).toHaveLength(1);
    expect(within(result).getByText("1 match (only the first are listed)")).toBeTruthy();
  });
});

describe("export dialog in a read-only tab (§3.2.3)", () => {
  test("toggling an option doesn't reload the workspace again", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ name: "Vee" }), "vee.json");
    await renderReadOnly(workspace, <ExportDialog ids={[id]} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    const exportButton = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Export" });
    await waitFor(() => expect(exportButton.disabled).toBe(false));
    const reload = vi.spyOn(workspace, "reload");
    const previews = vi.spyOn(workspace, "previewExport");
    const user = userEvent.setup();
    await user.click(within(dialog).getByLabelText(/provenance/));
    await user.click(within(dialog).getByLabelText("V3.1"));
    await waitFor(() => expect(previews).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(exportButton.disabled).toBe(false));
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a commit queued before a reload is refused and shown (§3.1.2)", () => {
  test("Add script waiting on the card while the workspace reloads: the change isn't applied and the reason shows", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await workspace.flush();
    await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
    await screen.findByText("No scripts.");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = workspace.card.bind(workspace);
    const card = vi.spyOn(workspace, "card").mockImplementationOnce(async (cardId: CardId) => { await gate; return real(cardId); });
    await userEvent.setup().click(screen.getByRole("button", { name: "Add script" }));
    await waitFor(() => expect(card).toHaveBeenCalled());
    await workspace.reload();
    release();
    expect((await screen.findByRole("alert")).textContent).toBe("This card was reloaded; your last change wasn't applied.");
    expect(await at(workspace, id, "/data/scripts")).toBeUndefined();
  });

  test("a change while the card is being reset is refused and shown", async () => {
    /** putRecord can be held, as a slow IndexedDB write would be. */
    class Gated extends MemoryStore {
      gate: Promise<void> | undefined;
      override async putRecord(record: CardRecord): Promise<void> {
        if (this.gate) await this.gate;
        return super.putRecord(record);
      }
    }
    const store = new Gated();
    const workspace = await Workspace.open({ store });
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
    await screen.findByText("No scripts.");
    await workspace.edit(id, [{ op: "replace", path: "/data/name", value: "Renamed" }], "Rename"); // an autosave for the reset to write first
    let release!: () => void;
    store.gate = new Promise<void>((r) => (release = r));
    const reset = workspace.reset(id);
    await new Promise((r) => setTimeout(r, 5));
    await userEvent.setup().click(screen.getByRole("button", { name: "Add script" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This card is being reset or restored; your change wasn't applied. Try again.");
    store.gate = undefined;
    release();
    await reset;
    expect(await at(workspace, id, "/data/scripts")).toBeUndefined();
  });
});
