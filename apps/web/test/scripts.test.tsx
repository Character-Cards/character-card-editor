import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import { PatternTesterContext } from "../src/scripts/PatternTester.tsx";
import type { PatternTester } from "../src/scripts/testPattern.ts";
import type { CardId, Workspace } from "@ccedit/workspace";
import { ScriptsTab, joinFind, splitFind } from "../src/editor/ScriptsTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const SOLD = { name: "Sold", find: "/\\[sold: \\d+\\]/g", replace: "", targets: ["ai_output"], mode: "display" };
const TIDY = { name: "Tidy", find: "/ +$/gm", replace: "", targets: ["ai_output", "user_input"], mode: "save", enabled: false };

async function setup(scripts?: unknown[]) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(scripts ? { scripts } : {}), "vee.json");
  await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("find", () => {
  test("splits at the last slash and joins back", () => {
    expect(splitFind("/a\\/b/gi")).toEqual({ pattern: "a\\/b", flags: "gi", ok: true });
    expect(splitFind("/x/g/")).toEqual({ pattern: "x/g", flags: "", ok: true });
    expect(splitFind("/ab/")).toEqual({ pattern: "ab", flags: "", ok: true });
    expect(splitFind("plain")).toEqual({ pattern: "plain", flags: "", ok: false });
    expect(joinFind("a/b", "g")).toBe("/a/b/g");
    expect(tabForPath("card", "/data/scripts/0/find")).toBe("scripts");
  });
});

describe("Scripts tab", () => {
  test("Add script adds a V4 script; pattern and flags write find", async () => {
    const { workspace, id, user } = await setup();
    expect(await screen.findByText("No scripts.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add script" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts")).toEqual([{ name: "New script", find: "/example/g", replace: "", targets: ["ai_output"], mode: "display" }]));
    const pane = await screen.findByRole("group", { name: "New script" });
    const pattern = within(pane).getByRole("textbox", { name: "Pattern" });
    await user.clear(pattern);
    await user.type(pattern, "colou?r");
    const flags = within(pane).getByRole("textbox", { name: "Flags" });
    await user.clear(flags);
    await user.type(flags, "gi");
    await user.click(within(pane).getByRole("textbox", { name: "Replacement" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/find")).toBe("/colou?r/gi"));
  });

  test("targets, mode, enabled, depth and trim write their fields", async () => {
    const { workspace, id, user } = await setup([SOLD]);
    const pane = await screen.findByRole("group", { name: "Sold" });
    await user.click(within(pane).getByLabelText("Lorebook text"));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/targets")).toEqual(["ai_output", "lorebook"]));
    expect(within(pane).getByText("Lorebook text is changed in prompt mode only.")).toBeTruthy();
    await user.selectOptions(within(pane).getByLabelText("Mode"), "prompt");
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/mode")).toBe("prompt"));
    await user.click(within(pane).getByLabelText("Enabled"));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/enabled")).toBe(false));
    await user.type(within(pane).getByRole("spinbutton", { name: "To depth" }), "3{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/max_depth")).toBe(3));
    await user.type(within(pane).getByRole("textbox", { name: "Add to Trim" }), "**{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/trim")).toEqual(["**"]));
    await user.click(within(pane).getByLabelText("Character's replies"));
    await user.click(within(pane).getByLabelText("Lorebook text"));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/targets")).toEqual([]));
    expect(within(pane).getByText("A script needs at least one target.")).toBeTruthy();
  });

  test("a language is written in its usual case; a bad tag is flagged", async () => {
    const { workspace, id, user } = await setup([SOLD]);
    const pane = await screen.findByRole("group", { name: "Sold" });
    const lang = within(pane).getByRole("textbox", { name: "Language (BCP 47)" });
    await user.type(lang, "zh-hant{Enter}");
    await user.click(within(pane).getByRole("textbox", { name: "Replacement" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/lang")).toBe("zh-Hant"));
    await user.clear(lang);
    await user.type(lang, "not a tag");
    await user.click(within(pane).getByRole("textbox", { name: "Replacement" }));
    expect(await within(pane).findByText(/isn't a language tag/)).toBeTruthy();
  });

  test("Move down and Delete are one undoable edit each", async () => {
    const { workspace, id, user } = await setup([SOLD, TIDY]);
    await user.click(within(await screen.findByRole("group", { name: "Sold" })).getByRole("button", { name: "Move down" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/scripts")) as { name: string }[]).map((s) => s.name)).toEqual(["Tidy", "Sold"]));
    expect(within(screen.getByRole("group", { name: "Tidy" })).getByRole<HTMLButtonElement>("button", { name: "Move up" }).disabled).toBe(true);
    await user.click(within(screen.getByRole("group", { name: "Tidy" })).getByRole("button", { name: "Delete script" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/scripts")) as { name: string }[]).map((s) => s.name)).toEqual(["Sold"]));
    await workspace.undo(id);
    expect(((await at(workspace, id, "/data/scripts")) as { name: string }[]).map((s) => s.name)).toEqual(["Tidy", "Sold"]);
    await screen.findByRole("group", { name: "Tidy" }); // the undo has rendered
    await user.click(within(screen.getByRole("group", { name: "Sold" })).getByRole("button", { name: "Delete script" }));
    await user.click(within(await screen.findByRole("group", { name: "Tidy" })).getByRole("button", { name: "Delete script" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts")).toBeUndefined());
  });

  test("a move commits the pattern still being typed first, to the script it was typed in", async () => {
    const { workspace, id, user } = await setup([SOLD, TIDY]);
    const tidy = await screen.findByRole("group", { name: "Tidy" });
    await user.type(within(tidy).getByRole("textbox", { name: "Replacement" }), "X");
    await user.click(within(tidy).getByRole("button", { name: "Move up" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts")).toEqual([{ ...TIDY, replace: "X" }, SOLD]));
  });

  test("each script has a Test panel that runs its pattern, flags and replacement", async () => {
    const calls: string[][] = [];
    const tester: PatternTester = {
      test: async (pattern, flags, replacement, text) => {
        calls.push([pattern, flags, replacement, text]);
        return { ok: true, output: "a [sold] b", matches: [{ index: 2, text: "[sold: 3]", groups: [], truncated: false }], truncated: false, outputTruncated: false, matchesTruncated: false };
      },
      dispose: () => undefined,
    };
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ scripts: [{ ...SOLD, replace: "[sold]" }] }), "vee.json");
    await renderWithWorkspace(workspace, <PatternTesterContext value={tester}><ScriptsTab id={id} /></PatternTesterContext>);
    const user = userEvent.setup();
    const pane = await screen.findByRole("group", { name: "Sold" });
    await user.click(within(pane).getByText("Test"));
    const panel = within(pane).getByRole("region", { name: "Test Sold" });
    await user.type(within(panel).getByLabelText("Sample text"), "a x b");
    await user.click(within(panel).getByRole("button", { name: "Run test" }));
    const result = await within(panel).findByRole("status", { name: "Test result" });
    expect(calls).toEqual([["\\[sold: \\d+\\]", "g", "[sold]", "a x b"]]);
    expect(within(result).getByText("a [sold] b")).toBeTruthy();
  });

  test("a pattern that doesn't compile is shown inline", async () => {
    await setup([{ ...SOLD, find: "/(unclosed/g" }]);
    const pane = await screen.findByRole("group", { name: "Sold" });
    expect(within(pane).getByRole("alert").textContent).toMatch(/^The pattern doesn't compile: /);
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ scripts: [SOLD, TIDY] }), "vee.json");
    await renderReadOnly(workspace, <ScriptsTab id={id} />);
    await screen.findByRole("group", { name: "Sold" });
    // The Test panels edit nothing, so they stay usable; every control that edits the card is disabled.
    const editing = (el: HTMLElement) => el.closest(".script-test") === null;
    for (const b of screen.getAllByRole("button").filter(editing)) expect((b as HTMLButtonElement).disabled).toBe(true);
    for (const c of screen.getAllByRole("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox").filter(editing)) expect((t as HTMLInputElement).readOnly).toBe(true);
    // The Test toggle and Run test (hidden until opened) stay enabled.
    for (const b of document.querySelectorAll<HTMLButtonElement>(".script-test button")) expect(b.disabled).toBe(false);
  });
});
