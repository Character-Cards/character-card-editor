import { liftFile, validate, type JsonObject } from "../../../packages/core/src/index.ts";
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

const SHA = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942dd4f1b";
const card = {
  spec: "chara_card_v4", spec_version: "4.0",
  data: {
    name: "E2E Picture", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "", mes_example: "",
    system_prompt: "", post_history_instructions: "", first_mes: "Hi.", alternate_greetings: [], group_only_greetings: [], creator_notes: "", extensions: {},
  },
};

async function enter(page: import("@playwright/test").Page, name: string, text: string) {
  const box = page.getByRole("textbox", { name, exact: true });
  await box.fill(text);
  await box.press("Enter");
}

test("an sdxl engine and a speech engine survive export and read-back", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "e2e-picture.json", mimeType: "application/json", buffer: json(card) }], ["E2E Picture"]);

  await openCard(page, "E2E Picture", "Picture");
  await page.getByLabel("Add engine").selectOption("sdxl");
  await enter(page, "sdxl model name", "Example Photo XL");
  await enter(page, "sdxl model sha256", SHA);
  const seed = page.getByRole("spinbutton", { name: "sdxl seed" });
  await seed.fill("5104");
  await seed.press("Enter");
  await page.getByRole("button", { name: "Add LoRA to sdxl" }).click();
  await enter(page, "sdxl LoRA 1 name", "Ponytail");
  await page.getByRole("button", { name: "Add setting to sdxl settings" }).click();
  await enter(page, "sdxl settings: name 1", "steps");
  await enter(page, "sdxl settings: steps", "6");

  await page.getByRole("tab", { name: "Voice", exact: true }).click();
  await page.getByRole("button", { name: "Add engine" }).click();
  await enter(page, "Key of engine custom", "kokoro");
  await page.getByRole("button", { name: "Add setting to kokoro settings" }).click();
  await enter(page, "kokoro settings: name 1", "voice_id");
  await enter(page, "kokoro settings: voice_id", "af_sarah");

  await cardList(page).getByText("E2E Picture", { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("JSON", { exact: true }).check();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);

  const lifted = liftFile(file.bytes, file.name);
  expect(lifted.report.form).toBe("v4");
  expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  const data = lifted.doc.data as JsonObject;
  expect((data.picture_prompt as JsonObject).engines).toEqual({
    sdxl: { model: { name: "Example Photo XL", sha256: SHA }, seed: 5104, loras: [{ name: "Ponytail" }], steps: 6 },
  });
  expect(data.voice).toEqual({ engines: { kokoro: { voice_id: "af_sarah" } } });
  expect(errors).toEqual([]);
});
