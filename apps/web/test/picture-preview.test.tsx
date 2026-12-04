import { describe, expect, test } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { importCard, openWorkspace, renderWithWorkspace, v4Card } from "./helpers.tsx";
import { PictureTab } from "../src/editor/PictureTab.tsx";

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const PP = {
  positive: "tall woman", negative: "blurry", emotions: { happy: "wide grin" },
  engines: { sdxl: { positive: "(tall woman:1.3)", emotions: { happy: "(wide grin:1.3)" }, model: { name: "M", sha256: SHA }, loras: [{ name: "Ponytail", weight: 0.8 }], seed: 5104, steps: 6 } },
};
async function setup(data: Record<string, unknown>) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <PictureTab id={id} />);
  const user = userEvent.setup();
  await user.click(await screen.findByText("Preview"));
  return { workspace, id, user, result: () => within(screen.getByRole("region", { name: "Chosen prompt" })) };
}

describe("Picture preview", () => {
  test("pony falls back to sdxl; the negative comes from the top level", async () => {
    const { workspace, id, user, result } = await setup({ picture_prompt: PP });
    await user.type(screen.getByRole("combobox", { name: "Model family" }), "pony");
    expect(result().getByText("(tall woman:1.3)")).toBeTruthy();
    expect(result().getByText("(from engine sdxl)")).toBeTruthy();
    expect(result().getByText("blurry")).toBeTruthy();
    expect(result().getByText("(from top level)")).toBeTruthy();
    expect(result().queryByText("Seed")).toBeNull();
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("an exact file shows its seed, LoRAs and settings; a short hash says why it matches nothing", async () => {
    const { user, result } = await setup({ picture_prompt: PP });
    const hash = screen.getByRole("textbox", { name: "Model file SHA-256" });
    await user.type(hash, SHA.slice(0, 9));
    expect(screen.getByText("A file is matched by 10 to 64 hexadecimal characters of its SHA-256.")).toBeTruthy();
    await user.type(hash, SHA.slice(9, 12).toUpperCase());
    expect(result().getByText("5104")).toBeTruthy();
    expect(result().getByText("Ponytail (0.8)")).toBeTruthy();
    expect(result().getByText("steps: 6")).toBeTruthy();
  });

  test("an expression is read as one of the eight", async () => {
    const { user, result } = await setup({ picture_prompt: PP });
    await user.type(screen.getByRole("combobox", { name: "Expression" }), "joy");
    expect(result().getByText("wide grin")).toBeTruthy();
  });

  test("the expression text says which level it came from", async () => {
    const { user, result } = await setup({ picture_prompt: { emotions: { sad: "tears" }, engines: { sdxl: { emotions: { happy: "(wide grin:1.3)" } } } } });
    await user.type(screen.getByRole("combobox", { name: "Model family" }), "sdxl");
    await user.type(screen.getByRole("combobox", { name: "Expression" }), "joy");
    expect(result().getByText("(wide grin:1.3)").parentElement!.textContent).toContain("(from engine sdxl)");
    await user.clear(screen.getByRole("combobox", { name: "Expression" }));
    await user.type(screen.getByRole("combobox", { name: "Expression" }), "sad");
    expect(result().getByText("tears").parentElement!.textContent).toContain("(from top level)");
  });

  test("the expression list offers the eight and the card's own names, once each", async () => {
    await setup({ picture_prompt: { emotions: { happy: "x", smug: "y" }, engines: { sdxl: { emotions: { smug: "z", wry: "w" } } } } });
    const list = screen.getByRole("combobox", { name: "Expression" }).getAttribute("list")!;
    const values = [...document.querySelectorAll(`datalist[id="${list}"] option`)].map((o) => o.getAttribute("value"));
    expect(values).toEqual(["neutral", "happy", "sad", "angry", "surprised", "embarrassed", "scared", "loving", "smug", "wry"]);
  });

  test("appearance, then nothing", async () => {
    const { result } = await setup({ appearance: "Tall, with a scar." });
    expect(result().getByText("Tall, with a scar.")).toBeTruthy();
    expect(result().getByText("(from appearance)")).toBeTruthy();
  });

  test("nothing to draw", async () => {
    const { result } = await setup({});
    expect(result().getAllByText("(nothing)").length).toBeGreaterThan(0);
  });
});
