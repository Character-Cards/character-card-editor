import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { VoiceTab } from "../src/editor/VoiceTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
/** The controls of a role that edit the card: the preview's own inputs (Task 6) only read it, so they stay usable. */
const controls = (role: string): HTMLElement[] => screen.getAllByRole(role).filter((el) => !el.closest(".picture-preview"));
async function setup(data: Record<string, unknown> = {}) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <VoiceTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("Voice tab", () => {
  test("the described voice writes its V4 paths, each undoable", async () => {
    const { workspace, id, user } = await setup();
    await user.selectOptions(await screen.findByLabelText("Voice gender"), "female");
    await user.selectOptions(screen.getByLabelText("Pitch"), "low");
    await user.type(screen.getByRole("textbox", { name: "Accent" }), "Welsh");
    await user.click(screen.getByRole("textbox", { name: "Voice description" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice")).toEqual({ gender: "female", pitch: "low", accent: "Welsh" }));
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/voice")).toEqual({ gender: "female", pitch: "low" });
  });

  test("an engine: add, rename, settings typed, text toggle, remove", async () => {
    const { workspace, id, user } = await setup();
    await user.click(await screen.findByRole("button", { name: "Add engine" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines")).toEqual({ custom: {} }));
    const key = await screen.findByRole("textbox", { name: "Key of engine custom" });
    await user.clear(key);
    await user.type(key, "kokoro{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines")).toEqual({ kokoro: {} }));
    await user.click(await screen.findByRole("button", { name: "Add setting to kokoro settings" }));
    await user.click(await screen.findByRole("button", { name: "Add setting to kokoro settings" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines/kokoro")).toEqual({ setting: "", setting_2: "" }));
    const name1 = screen.getByRole("textbox", { name: "kokoro settings: name 1" });
    await user.clear(name1);
    await user.type(name1, "voice_id{Enter}");
    await user.type(await screen.findByRole("textbox", { name: "kokoro settings: voice_id" }), "af_sarah{Enter}");
    const name2 = screen.getByRole("textbox", { name: "kokoro settings: name 2" });
    await user.clear(name2);
    await user.type(name2, "speed{Enter}");
    await user.type(await screen.findByRole("textbox", { name: "kokoro settings: speed" }), "1.2{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines/kokoro")).toEqual({ voice_id: "af_sarah", speed: 1.2 }));
    await user.click(screen.getByRole("checkbox", { name: "kokoro settings: speed as text" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/engines/kokoro/speed")).toBe("1.2"));
    await user.click(screen.getByRole("button", { name: "Remove engine kokoro" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice")).toBeUndefined());
  });

  test("an engine key that is empty or taken is refused", async () => {
    const { workspace, id, user } = await setup({ voice: { engines: { a: {}, b: {} } } });
    const key = await screen.findByRole("textbox", { name: "Key of engine a" });
    await user.clear(key);
    await user.type(key, "b{Enter}");
    expect(await screen.findByText("Another engine is already named b.")).toBeTruthy();
    await user.clear(key);
    await user.tab();
    expect(await screen.findByText("An engine needs a name.")).toBeTruthy();
    expect(Object.keys((await at(workspace, id, "/data/voice/engines")) as object)).toEqual(["a", "b"]);
  });

  test("unknown keys and wrong-typed values are kept; a JSON setting must parse", async () => {
    const { workspace, id, user } = await setup({ voice: { gender: "female", x_other: 1, engines: { k: { nested: { deep: 1 } }, bad: "not an object" } } });
    await user.type(await screen.findByRole("textbox", { name: "Accent" }), "x{Enter}");
    await user.click(screen.getByRole("textbox", { name: "Voice description" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/voice/accent")).toBe("x"));
    expect(await at(workspace, id, "/data/voice/x_other")).toBe(1);
    expect(await at(workspace, id, "/data/voice/engines/bad")).toBe("not an object");
    expect((screen.getByRole("textbox", { name: "Value of engine bad (JSON)" }) as HTMLInputElement).value).toBe("\"not an object\"");
    const nested = screen.getByRole("textbox", { name: "k settings: nested" });
    expect((nested as HTMLInputElement).value).toBe("{\"deep\":1}");
    await user.clear(nested);
    await user.type(nested, "{{{Enter}");
    expect(await screen.findByText("Not valid JSON.")).toBeTruthy();
    expect(await at(workspace, id, "/data/voice/engines/k/nested")).toEqual({ deep: 1 });
  });

  test("wrong-typed voice values are shown as found and kept until edited", async () => {
    const a = await setup({ voice: "loud" });
    expect((await screen.findByRole("textbox", { name: "Voice (not an object, JSON)" }) as HTMLInputElement).value).toBe("\"loud\"");
    expect(await at(a.workspace, a.id, "/data/voice")).toBe("loud");
  });

  test("a non-object engines map is shown as a JSON row", async () => {
    const { workspace, id } = await setup({ voice: { engines: [1] } });
    expect((await screen.findByRole("textbox", { name: "Speech engines (not an object, JSON)" }) as HTMLInputElement).value).toBe("[1]");
    expect(await at(workspace, id, "/data/voice/engines")).toEqual([1]);
  });

  test("a non-string gender is shown as found", async () => {
    const { workspace, id } = await setup({ voice: { gender: 5 } });
    const select = (await screen.findByLabelText("Voice gender")) as HTMLSelectElement;
    expect(within(select).getByText("5 (not a V4 value)")).toBeTruthy();
    expect(await at(workspace, id, "/data/voice/gender")).toBe(5);
  });

  test("routing and the tab list", async () => {
    expect(tabForPath("card", "/data/voice/engines/x")).toBe("voice");
    expect(tabForPath("card", "/data/voice")).toBe("voice");
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <EditorTabs id={id} />);
    const labels = within(await screen.findByRole("tablist", { name: "Editor tabs" })).getAllByRole("tab").map((t) => t.textContent);
    expect(labels.indexOf("Voice")).toBeGreaterThan(labels.indexOf("Meta & rating"));
    expect(labels.indexOf("Voice")).toBeLessThan(labels.indexOf("Raw JSON"));
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ voice: { engines: { k: { a: 1 } } } }), "vee.json");
    await renderReadOnly(workspace, <VoiceTab id={id} />);
    await screen.findByLabelText("Voice gender");
    await waitFor(() => {
      for (const s of controls("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
      for (const b of controls("button").filter((b) => b.tagName === "BUTTON")) expect((b as HTMLButtonElement).disabled).toBe(true);
      for (const c of controls("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
      for (const t of controls("textbox")) expect((t as HTMLInputElement).readOnly).toBe(true);
    });
  });
});
