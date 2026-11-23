import { describe, expect, test } from "vitest";
import type { ReactNode } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { MetaTab } from "../src/editor/MetaTab.tsx";
import { VariablesTab } from "../src/editor/VariablesTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

async function setup(ui: (id: CardId) => ReactNode, data: Record<string, unknown> = {}) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, ui(id));
  return { workspace, id, user: userEvent.setup() };
}

describe("tabs and routing", () => {
  test("cards get Variables and Meta & rating; lorebooks don't", async () => {
    const workspace = await openWorkspace();
    const card = await importCard(workspace, v4Card(), "vee.json");
    const book = await importCard(workspace, { spec: "lorebook_v3", data: { entries: [], extensions: {} } }, "book.json");
    const { unmount } = await renderWithWorkspace(workspace, <EditorTabs id={card} />);
    const tabs = await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(expect.arrayContaining(["Variables", "Meta & rating"]));
    unmount();
    await renderWithWorkspace(workspace, <EditorTabs id={book} />);
    const bookTabs = await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(within(bookTabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Lorebook", "Raw JSON", "Original"]);
  });

  test("tabForPath sends meta fields, editor data and variables to their tabs", () => {
    expect(tabForPath("card", "/data/rating")).toBe("meta");
    expect(tabForPath("card", "/data/license/url")).toBe("meta");
    expect(tabForPath("card", "/data/extensions/ccedit/original/~1data~1name")).toBe("meta");
    expect(tabForPath("card", "/data/extensions/other")).toBe("raw");
    expect(tabForPath("card", "/data/variables/hp")).toBe("variables");
  });
});

describe("Meta & rating tab", () => {
  test("rating: a choice is one undoable edit; Not stated removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.selectOptions(await screen.findByLabelText("Rating"), "mature");
    await waitFor(async () => expect(await at(workspace, id, "/data/rating")).toBe("mature"));
    await user.selectOptions(screen.getByLabelText("Rating"), "");
    await waitFor(async () => expect(await at(workspace, id, "/data/rating")).toBeUndefined());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/rating")).toBe("mature");
  });

  test("content warnings: chips from the V4 list toggle; the last one off removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.click(await screen.findByLabelText("Violence"));
    await user.click(screen.getByLabelText("Horror"));
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toEqual(["violence", "horror"]));
    await user.click(screen.getByLabelText("Violence"));
    await user.click(screen.getByLabelText("Horror"));
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toBeUndefined());
  });

  test("a warning of one's own needs x_; unknown ones from the card are kept and shown", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, { content_warnings: ["gore", "future_thing"] });
    expect(await screen.findByText("future_thing")).toBeTruthy();
    const input = screen.getByRole("textbox", { name: "Add to Other content warnings" });
    await user.type(input, "spiders{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/starts with x_/);
    expect(await at(workspace, id, "/data/content_warnings")).toEqual(["gore", "future_thing"]);
    await user.type(input, "x_spiders{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toEqual(["gore", "future_thing", "x_spiders"]));
    await user.click(screen.getByRole("button", { name: "Remove future_thing" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toEqual(["gore", "x_spiders"]));
  });

  test("characters_adult: absent is Not stated, never false", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    const select = await screen.findByLabelText<HTMLSelectElement>("Characters are adults");
    expect(select.value).toBe("");
    await user.selectOptions(select, "no");
    await waitFor(async () => expect(await at(workspace, id, "/data/characters_adult")).toBe(false));
    await user.selectOptions(select, "yes");
    await waitFor(async () => expect(await at(workspace, id, "/data/characters_adult")).toBe(true));
    await user.selectOptions(select, "");
    await waitFor(async () => expect(await at(workspace, id, "/data/characters_adult")).toBeUndefined());
  });

  test("licence id and an https URL typed in one go both land in one object; emptying both removes it", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Licence (SPDX id)" }), "CC-BY-4.0");
    await user.type(screen.getByRole("textbox", { name: "Licence URL" }), "https://x.test");
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/license")).toEqual({ id: "CC-BY-4.0", url: "https://x.test" }));
    await user.clear(screen.getByRole("textbox", { name: "Licence URL" }));
    await user.clear(screen.getByRole("textbox", { name: "Licence (SPDX id)" }));
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/license")).toBeUndefined());
  });

  test("a URL without an id is not committed", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Licence URL" }), "https://x.test");
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    expect(await screen.findByText("A licence needs an id.")).toBeTruthy();
    expect(await at(workspace, id, "/data/license")).toBeUndefined();
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("a URL typed before the id lands with it in one undo step", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Licence URL" }), "https://x.test");
    await user.type(screen.getByRole("textbox", { name: "Licence (SPDX id)" }), "MIT");
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/license")).toEqual({ id: "MIT", url: "https://x.test" }));
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/license")).toBeUndefined();
  });

  test("clearing the id while a URL remains is refused", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, { license: { id: "MIT", url: "https://x.test" } });
    await user.clear(await screen.findByRole("textbox", { name: "Licence (SPDX id)" }));
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    expect(await screen.findByText("A licence needs an id.")).toBeTruthy();
    expect(await at(workspace, id, "/data/license")).toEqual({ id: "MIT", url: "https://x.test" });
  });

  test("a newly typed non-https URL is not committed", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, { license: { id: "MIT" } });
    await user.type(await screen.findByRole("textbox", { name: "Licence URL" }), "http://x.test");
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    expect(await screen.findByText("The licence URL must start with https://")).toBeTruthy();
    expect(await at(workspace, id, "/data/license")).toEqual({ id: "MIT" });
  });

  test("a non-https URL already in the card is shown with the warning and kept", async () => {
    const { workspace, id } = await setup((id) => <MetaTab id={id} />, { license: { id: "MIT", url: "http://old.test" } });
    expect(await screen.findByText("The licence URL must start with https://")).toBeTruthy();
    expect(await at(workspace, id, "/data/license")).toEqual({ id: "MIT", url: "http://old.test" });
  });

  test("a select shows a card value that is not an option", async () => {
    await setup((id) => <MetaTab id={id} />, { rating: "weird" });
    expect((await screen.findByLabelText<HTMLSelectElement>("Rating")).value).toBe("weird");
    expect(screen.getByText("weird (not a V4 value)")).toBeTruthy();
  });

  test("narration, user point of view, voice and appearance write their V4 paths", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.selectOptions(await screen.findByLabelText("Person"), "second");
    await user.selectOptions(screen.getByLabelText("Tense"), "past");
    await user.click(screen.getByLabelText("nonbinary"));
    await user.click(screen.getByLabelText("female"));
    await user.selectOptions(screen.getByLabelText("Pitch"), "low");
    typeCode("Appearance", "Tall, with a scar.");
    await waitFor(async () => expect(await at(workspace, id, "/data/appearance")).toBe("Tall, with a scar."));
    expect(await at(workspace, id, "/data/narration")).toEqual({ person: "second", tense: "past" });
    expect(await at(workspace, id, "/data/user_pov")).toEqual({ genders: ["female", "nonbinary"] });
    expect(await at(workspace, id, "/data/voice")).toEqual({ pitch: "low" });
    for (const path of ["/data/rating", "/data/narration/person", "/data/voice/pitch", "/data/appearance", "/data/extensions/ccedit"]) {
      expect(document.querySelector(`[data-path="${path}"]`)).not.toBeNull();
    }
  });

  test("a kept original is removed after confirming, as one undoable edit", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, {
      extensions: { ccedit: { original: { "/data/name": "Old", "/data/foo": 1 } } },
    });
    // An import drops provenance (it belongs to an export), so it is added here as an export would leave it.
    await workspace.edit(id, [{ op: "add", path: "/data/extensions/ccedit/source", value: { fileName: "old.json", form: "v2" } }], "Provenance");
    expect(within(await screen.findByLabelText("Provenance")).getByText("old.json")).toBeTruthy();
    const kept = screen.getByRole("list", { name: "Kept originals" });
    await user.click(within(kept).getByRole("button", { name: "Remove kept original /data/foo" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove this kept original?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/extensions/ccedit/original")).toEqual({ "/data/name": "Old" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Remove kept original /data/name" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/extensions/ccedit/original")).toBeUndefined());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/extensions/ccedit/original")).toEqual({ "/data/name": "Old" });
  });

  test("Cancel keeps the kept original", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, { extensions: { ccedit: { original: { "/data/foo": 1 } } } });
    await user.click(await screen.findByRole("button", { name: "Remove kept original /data/foo" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(await at(workspace, id, "/data/extensions/ccedit/original")).toEqual({ "/data/foo": 1 });
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ extensions: { ccedit: { original: { "/data/foo": 1 } } } }), "vee.json");
    await renderReadOnly(workspace, <MetaTab id={id} />);
    await screen.findByLabelText("Rating");
    await waitFor(() => {
      for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
      for (const c of screen.getAllByRole("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
      for (const t of screen.getAllByRole("textbox").filter((t) => t.tagName === "INPUT")) expect((t as HTMLInputElement).readOnly).toBe(true);
      expect(screen.getByRole<HTMLButtonElement>("button", { name: "Remove kept original /data/foo" }).disabled).toBe(true);
      expect(screen.getByRole("textbox", { name: "Appearance" }).getAttribute("contenteditable")).toBe("false");
    });
  });
});

describe("Variables tab", () => {
  test("add, type a value, rename (order kept), delete; each is undoable", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10", mood: "calm" } });
    await user.click(await screen.findByRole("button", { name: "Add variable" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ hp: "10", mood: "calm", variable: "" }));
    await user.type(await screen.findByRole("textbox", { name: "Value of variable" }), "x");
    const hpName = screen.getByRole("textbox", { name: "Name of variable 1" });
    await user.clear(hpName);
    await user.type(hpName, "health{Enter}");
    await waitFor(async () => expect(Object.entries((await at(workspace, id, "/data/variables")) as object)).toEqual([["health", "10"], ["mood", "calm"], ["variable", "x"]]));
    await user.click(screen.getByRole("button", { name: "Delete mood" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ health: "10", variable: "x" }));
    await workspace.undo(id);
    expect(Object.keys((await at(workspace, id, "/data/variables")) as object)).toEqual(["health", "mood", "variable"]);
  });

  test("a taken or empty name is an inline error and is not committed", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10", mood: "calm" } });
    const second = await screen.findByRole("textbox", { name: "Name of variable 2" });
    await user.clear(second);
    await user.type(second, "hp{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Another variable is already named hp.");
    await user.clear(second);
    await user.tab();
    expect((await screen.findByRole("alert")).textContent).toBe("A variable needs a name.");
    expect(await at(workspace, id, "/data/variables")).toEqual({ hp: "10", mood: "calm" });
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("a rename and a value typed in one burst both land", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10" } });
    const name = await screen.findByRole("textbox", { name: "Name of variable 1" });
    await user.clear(name);
    await user.type(name, "health");
    await user.type(screen.getByRole("textbox", { name: "Value of hp" }), "0");
    await user.click(screen.getByRole("button", { name: "Add variable" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ health: "100", variable: "" }));
  });

  test("deleting the last variable removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10" } });
    await user.click(await screen.findByRole("button", { name: "Delete hp" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toBeUndefined());
    expect(await screen.findByText("No variables.")).toBeTruthy();
  });

  test("read-only: names, values and buttons are disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ variables: { hp: "10" } }), "vee.json");
    await renderReadOnly(workspace, <VariablesTab id={id} />);
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Name of variable 1" })).readOnly).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Value of hp" }).readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add variable" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete hp" }).disabled).toBe(true);
  });

  test("a non-text value is read-only with a note; rename carries it unchanged; :: warns", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { n: 5, "a::b": "x" } });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Value of n" })).readOnly).toBe(true);
    expect(screen.getByText("Not text — change it in Raw JSON.")).toBeTruthy();
    expect(screen.getByText(/:: in a name or value/)).toBeTruthy();
    const name = screen.getByRole("textbox", { name: "Name of variable 1" });
    await user.clear(name);
    await user.type(name, "count{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ count: 5, "a::b": "x" }));
  });
});
