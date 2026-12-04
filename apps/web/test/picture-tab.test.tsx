import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { PictureTab } from "../src/editor/PictureTab.tsx";
import { focusField, tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode, v4Card } from "./helpers.tsx";

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
/** The controls of a role that edit the card: the preview's own inputs (Task 6) only read it, so they stay usable. */
const controls = (role: string): HTMLElement[] => screen.getAllByRole(role).filter((el) => !el.closest(".picture-preview"));
async function setup(data: Record<string, unknown> = {}) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <PictureTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}
async function retype(user: ReturnType<typeof userEvent.setup>, name: string, text: string) {
  const box = await screen.findByRole("textbox", { name });
  await user.clear(box);
  if (text) await user.type(box, text);
  await user.keyboard("{Enter}");
}

describe("Picture tab", () => {
  test("appearance and the top-level prompts", async () => {
    const { workspace, id } = await setup();
    await screen.findByRole("textbox", { name: "Appearance" });
    typeCode("Appearance", "Tall, with a scar.");
    typeCode("Draw", "tall woman, scar");
    typeCode("Avoid", "blurry");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "tall woman, scar", negative: "blurry" }));
    expect(await at(workspace, id, "/data/appearance")).toBe("Tall, with a scar.");
  });

  test("expressions: add, type, rename, refuse a taken name, remove", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { emotions: { sad: "tears" } } });
    await user.selectOptions(await screen.findByLabelText("Add to Expressions"), "happy");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/emotions")).toEqual({ sad: "tears", happy: "" }));
    await user.type(await screen.findByRole("textbox", { name: "Expressions: happy" }), "wide grin");
    await retype(user, "Expressions: name 1", "happy");
    expect(await screen.findByText("Another expression is already named happy.")).toBeTruthy();
    await retype(user, "Expressions: name 1", "scared");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/emotions")).toEqual({ scared: "tears", happy: "wide grin" }));
    await user.click(screen.getByRole("button", { name: "Remove Expressions: scared" }));
    await user.click(await screen.findByRole("button", { name: "Remove Expressions: happy" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toBeUndefined());
  });

  test("an engine: Appendix G menu, prompts, model, seed, LoRAs, settings", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { engines: { flux1: {} } } });
    const add = await screen.findByLabelText<HTMLSelectElement>("Add engine");
    expect([...add.options].filter((o) => o.disabled).map((o) => o.value)).toEqual(["flux1"]);
    expect([...add.options].map((o) => o.value).slice(1, 12)).toEqual(["sd1", "sd2", "sdxl", "pony", "illustrious", "noobai", "sd3", "flux1", "qwen-image", "novelai-v3", "novelai-v4"]);
    await user.selectOptions(add, "sdxl");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines")).toEqual({ flux1: {}, sdxl: {} }));
    typeCode("sdxl Draw", "(tall:1.2)");
    await retype(user, "sdxl model name", "Example Photo XL");
    await retype(user, "sdxl model sha256", SHA.slice(0, 20));
    expect(await screen.findByText("The SHA-256 of the whole file: 64 hexadecimal characters.")).toBeTruthy();
    await retype(user, "sdxl model sha256", SHA.toUpperCase());
    await retype(user, "sdxl model URL", "http://x.test/m");
    expect(await screen.findByText("The URL must start with https://")).toBeTruthy();
    await retype(user, "sdxl model URL", "");
    await user.type(screen.getByRole("spinbutton", { name: "sdxl seed" }), "5104{Enter}");
    await user.click(screen.getByRole("button", { name: "Add LoRA to sdxl" }));
    await retype(user, "sdxl LoRA 1 name", "Ponytail");
    await user.type(screen.getByRole("spinbutton", { name: "sdxl LoRA 1 weight" }), "0.8{Enter}");
    await user.click(screen.getByRole("button", { name: "Add LoRA to sdxl" }));
    await retype(user, "sdxl LoRA 2 name", "Freckles");
    await user.click(screen.getByRole("button", { name: "Move sdxl LoRA 2 up" }));
    await user.click(screen.getByRole("button", { name: "Add setting to sdxl settings" }));
    await retype(user, "sdxl settings: name 1", "seed");
    expect(await screen.findByText("seed has its own field.")).toBeTruthy();
    await retype(user, "sdxl settings: name 1", "steps");
    await retype(user, "sdxl settings: steps", "6");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl")).toEqual({
      positive: "(tall:1.2)", model: { name: "Example Photo XL", sha256: SHA }, seed: 5104,
      loras: [{ name: "Freckles" }, { name: "Ponytail", weight: 0.8 }], steps: 6,
    }));
    await user.click(screen.getByRole("button", { name: "Remove sdxl LoRA 1" }));
    await user.click(await screen.findByRole("button", { name: "Remove sdxl LoRA 1" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl/loras")).toBeUndefined());
  });

  test("engine keys: lowercase, renamed in place; unknown keys kept", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { x_mine: 1, engines: { a: { cfg: 1.5, x_other: { k: 1 } }, b: {} } } });
    await retype(user, "Key of engine a", "Pony");
    expect(await screen.findByText("Engine keys are lowercase (V4 §5.6).")).toBeTruthy();
    await retype(user, "Key of engine a", "pony");
    await waitFor(async () => expect(Object.keys((await at(workspace, id, "/data/picture_prompt/engines")) as object)).toEqual(["pony", "b"]));
    expect(await at(workspace, id, "/data/picture_prompt/engines/pony")).toEqual({ cfg: 1.5, x_other: { k: 1 } });
    expect(await at(workspace, id, "/data/picture_prompt/x_mine")).toBe(1);
  });

  test("a non-object engine entry is shown and kept; removing every engine removes engines", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { positive: "p", engines: { sdxl: "oops" } } });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Value of engine sdxl (JSON)" })).value).toBe("\"oops\"");
    typeCode("Draw", "q");
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "q", engines: { sdxl: "oops" } }));
    await user.click(screen.getByRole("button", { name: "Remove engine sdxl" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "q" }));
  });

  test("routing and the tab list", async () => {
    expect(tabForPath("card", "/data/appearance")).toBe("picture");
    expect(tabForPath("card", "/data/picture_prompt/engines/sdxl/loras/0")).toBe("picture");
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <EditorTabs id={id} />);
    const labels = within(await screen.findByRole("tablist", { name: "Editor tabs" })).getAllByRole("tab").map((t) => t.textContent);
    const m = labels.indexOf("Meta & rating");
    expect(labels.slice(m, m + 3)).toEqual(["Meta & rating", "Picture", "Voice"]);
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ picture_prompt: { emotions: { happy: "g" }, engines: { sdxl: { loras: [{ name: "l" }], steps: 6 } } } }), "vee.json");
    await renderReadOnly(workspace, <PictureTab id={id} />);
    await screen.findByLabelText("Add engine");
    await waitFor(() => {
      for (const s of controls("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
      for (const b of controls("button").filter((b) => b.tagName === "BUTTON")) expect((b as HTMLButtonElement).disabled).toBe(true);
      for (const t of controls("textbox").filter((t) => t.tagName === "INPUT")) expect((t as HTMLInputElement).readOnly).toBe(true);
      for (const n of controls("spinbutton")) expect((n as HTMLInputElement).readOnly).toBe(true);
      expect(screen.getByRole("textbox", { name: "Appearance" }).getAttribute("contenteditable")).toBe("false");
    });
  });
});

describe("Picture tab: wrong-typed values are shown as found", () => {
  test("a picture_prompt that is not an object", async () => {
    const { workspace, id } = await setup({ picture_prompt: "oops" });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Picture prompt (not an object, JSON)" })).value).toBe("\"oops\"");
    expect(await at(workspace, id, "/data/picture_prompt")).toBe("oops");
  });

  test("a non-object LoRA is a JSON row that can be fixed in place", async () => {
    const { workspace, id, user } = await setup({ picture_prompt: { engines: { sdxl: { loras: ["style.safetensors"] } } } });
    const row = await screen.findByRole<HTMLInputElement>("textbox", { name: "sdxl LoRA 1 (JSON)" });
    expect(row.value).toBe("\"style.safetensors\"");
    await user.clear(row);
    await user.type(row, '{{"name":"style"}{Enter}');
    await waitFor(async () => expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl/loras")).toEqual([{ name: "style" }]));
  });

  test("an uppercase expression name is refused", async () => {
    const { user } = await setup({ picture_prompt: { emotions: { sad: "tears" } } });
    await retype(user, "Expressions: name 1", "Sad2");
    expect(await screen.findByText("Expression names are lowercase (V4 §5.6).")).toBeTruthy();
  });

  test("an error on a non-object picture_prompt focuses its JSON row; a collapsed engine opens for focus", async () => {
    await setup({ picture_prompt: "oops" });
    expect(focusField(document.body, "/data/picture_prompt")).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Picture prompt (not an object, JSON)" }));
  });

  test("focusing a field inside a collapsed engine opens it", async () => {
    await setup({ picture_prompt: { engines: { sdxl: { seed: 1 } } } });
    const details = document.body.querySelector<HTMLDetailsElement>("details.engine")!;
    details.open = false;
    expect(focusField(document.body, "/data/picture_prompt/engines/sdxl/seed")).toBe(true);
    expect(details.open).toBe(true);
  });

  test("engines that is not an object", async () => {
    const { workspace, id } = await setup({ picture_prompt: { positive: "p", engines: [1] } });
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Picture engines (not an object, JSON)" })).value).toBe("[1]");
    expect(await at(workspace, id, "/data/picture_prompt")).toEqual({ positive: "p", engines: [1] });
  });
});

describe("Picture tab: wrong-typed model and weight", () => {
  test("an array model is hinted and kept (import drops null, so null cannot reach the editor)", async () => {
    const { workspace, id } = await setup({ picture_prompt: { engines: { sdxl: { model: ["m"] } } } });
    expect(await screen.findByText(/Not a model file: \["m"\]/)).toBeTruthy();
    expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl")).toEqual({ model: ["m"] });
  });

  test("a string LoRA weight is hinted and kept", async () => {
    const { workspace, id } = await setup({ picture_prompt: { engines: { sdxl: { loras: [{ name: "l", weight: "0.8" }] } } } });
    expect(await screen.findByText("Not a number: \"0.8\"")).toBeTruthy();
    expect(await at(workspace, id, "/data/picture_prompt/engines/sdxl/loras/0/weight")).toBe("0.8");
  });
});
