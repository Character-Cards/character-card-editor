import { liftFile, readChunks, textChunk, v4AsV3, validate, writeChunks, type JsonObject } from "../../../packages/core/src/index.ts";
import { readText } from "../../../packages/core/src/container/png.ts";
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

// Phase 3 end to end (spec §8), in both browsers and both builds; the `netViolations` fixture guards each context.

const V2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "E2E PNG", description: "From a PNG.", personality: "", scenario: "", first_mes: "Hi {{user}}.", mes_example: "", creator_notes: "", system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: ["fantasy"], creator: "e2e", character_version: "1", extensions: {} } };
/** A valid 1×1 PNG. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A V2 card in a PNG `chara` chunk, written with the core's PNG chunk writer. */
function pngCard(): Buffer {
  const chunks = readChunks(new Uint8Array(Buffer.from(PIXEL, "base64")));
  const end = chunks.findIndex((c) => c.type === "IEND");
  chunks.splice(end, 0, textChunk("chara", Buffer.from(JSON.stringify(V2)).toString("base64")));
  return Buffer.from(writeChunks(chunks));
}

/** The card payloads of a PNG by keyword, decoded from base64 JSON. */
function payloads(bytes: Uint8Array): Map<string, JsonObject> {
  const out = new Map<string, JsonObject>();
  for (const chunk of readChunks(bytes)) {
    const text = chunk.type === "tEXt" ? readText(chunk) : null;
    if (text) out.set(text.keyword, JSON.parse(Buffer.from(text.text, "base64").toString("utf8")) as JsonObject);
  }
  return out;
}

test("export a card as a V4 + V3.1 PNG: both chunks, no chara, and ccv3 is v4AsV3 of ccv4", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "e2e-png.png", mimeType: "image/png", buffer: pngCard() }], ["E2E PNG"]);
  await cardList(page).getByText("E2E PNG", { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("PNG", { exact: true }).check();
  // PNG defaults to the companion target (user decision; core defaultTarget).
  await expect(dialog.getByLabel("V4 + V3.1", { exact: true })).toBeChecked();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);
  expect(file.name).toBe("e2e-png.v4+v31.png");

  const found = payloads(file.bytes);
  expect([...found.keys()].sort()).toEqual(["ccv3", "ccv4"]);
  const v4 = found.get("ccv4")!;
  const v3 = found.get("ccv3")!;
  expect(v4.spec).toBe("chara_card_v4");
  expect(v3).toEqual(v4AsV3(v4, "card").doc);
  expect((v3.data as JsonObject).name).toBe("E2E PNG");
  // Read back with the core, the file is a clean V4 card (the reader prefers ccv4).
  const lifted = liftFile(file.bytes, file.name);
  expect(lifted.report.form).toBe("v4");
  expect((lifted.doc.data as JsonObject).name).toBe("E2E PNG");
  expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  expect(errors).toEqual([]);
});

/** A V4 card with two scripts: a plain one, and one whose pattern backtracks for ever on a run of "a"s. */
const SCRIPTED = {
  spec: "chara_card_v4", spec_version: "4.0",
  data: {
    name: "E2E Scripts", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "", mes_example: "",
    system_prompt: "", post_history_instructions: "", first_mes: "Hi.", alternate_greetings: [], group_only_greetings: [],
    creator_notes: "", extensions: {},
    scripts: [
      { name: "Colour", find: "/colou?r/gi", replace: "hue", targets: ["ai_output"], mode: "display" },
      { name: "Runaway", find: "/^(a+)+$/", replace: "", targets: ["ai_output"], mode: "display" },
    ],
  },
};

test("the Scripts tab's Test panel runs a pattern in its Worker; a runaway pattern is stopped as too slow", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "e2e-scripts.json", mimeType: "application/json", buffer: json(SCRIPTED) }], ["E2E Scripts"]);
  await openCard(page, "E2E Scripts", "Scripts");

  const panel = async (script: string) => {
    const pane = page.getByRole("group", { name: script });
    await pane.getByRole("button", { name: "Test", exact: true }).click(); // opens the Test panel
    return pane.getByRole("region", { name: `Test ${script}` });
  };

  const colour = await panel("Colour");
  await colour.getByLabel("Sample text").fill("Color and colour.");
  await colour.getByRole("button", { name: "Run test" }).click();
  const result = colour.getByRole("status", { name: "Test result" });
  await expect(result).toContainText("2 matches");
  await expect(result.locator("pre.pattern-output")).toHaveText("hue and hue.");

  const runaway = await panel("Runaway");
  await runaway.getByLabel("Sample text").fill(`${"a".repeat(40)}!`);
  await runaway.getByRole("button", { name: "Run test" }).click();
  await expect(runaway.getByRole("alert")).toContainText("pattern too slow", { timeout: 5000 });

  // The stopped Worker is replaced: the next test runs.
  await colour.getByLabel("Sample text").fill("COLOR");
  await colour.getByRole("button", { name: "Run test" }).click();
  await expect(result.locator("pre.pattern-output")).toHaveText("hue");
  // Testing never changed the card.
  await page.getByRole("tab", { name: "Raw JSON", exact: true }).click();
  await expect(page.getByRole("region", { name: "Raw JSON" })).toContainText('"replace": "hue"');
  expect(errors).toEqual([]);
});
