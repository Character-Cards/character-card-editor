import { liftFile, validate, type JsonObject } from "../../../packages/core/src/index.ts";
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

// Phase 4 end to end (spec §7), in both browsers and both builds; the `netViolations` fixture guards each context.

/** A valid 1×1 PNG. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const file = (name: string, value: unknown) => ({ name, mimeType: "application/json", buffer: json(value) });

test("a blank card: fill the name, add a picture, export PNG and read it back", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Blank card" }).click();
  await expect(page.getByRole("tab", { name: "Character", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Original", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Review", exact: true })).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill("E2E Blank");
  await expect(cardList(page).getByText("E2E Blank", { exact: true })).toBeVisible();
  await expect(cardList(page).getByText("new", { exact: true })).toBeVisible();

  // No picture yet: PNG is offered only with one.
  await actions(page).getByRole("button", { name: "Export…" }).click();
  let dialog = page.getByRole("dialog", { name: "Export cards" });
  await expect(dialog.getByLabel("PNG", { exact: true })).toBeDisabled();
  await expect(dialog.getByText("Add a main picture in Assets to export as PNG.")).toBeVisible();
  await expect(dialog.getByLabel("JSON", { exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("tab", { name: "Assets", exact: true }).click();
  await page.getByRole("group", { name: "main (icon)" }).getByLabel("Replace the file of main").setInputFiles({ name: "face.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByRole("group", { name: "main (icon)" }).getByRole("img")).toBeVisible();

  await actions(page).getByRole("button", { name: "Export…" }).click();
  dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("PNG", { exact: true }).check();
  await expect(dialog.getByLabel("V4 + V3.1", { exact: true })).toBeChecked();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const out = await bytesOf(await downloaded);
  expect(out.name).toBe("E2E-Blank.v4+v31.png");
  const lifted = liftFile(out.bytes, out.name);
  expect(lifted.report.form).toBe("v4");
  const data = lifted.doc.data as JsonObject;
  expect(data.name).toBe("E2E Blank");
  expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  expect(errors).toEqual([]);
});

/** A V2 card with a two-entry lorebook (no book name, so the extracted book is "<card name> lorebook"). */
const BOOKED = {
  spec: "chara_card_v2", spec_version: "2.0",
  data: {
    name: "E2E Booked", description: "", personality: "", scenario: "", first_mes: "Hi.", mes_example: "", creator_notes: "", system_prompt: "",
    post_history_instructions: "", alternate_greetings: [], tags: [], creator: "e2e", character_version: "1", extensions: {},
    character_book: {
      extensions: {},
      entries: [
        { id: 1, keys: ["castle"], content: "The castle.", enabled: true, insertion_order: 1, extensions: {} },
        { id: 2, keys: ["tower"], content: "The tower.", enabled: true, insertion_order: 2, extensions: {} },
      ],
    },
  },
};

test("extract a card's lorebook and export it", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-booked.json", BOOKED)], ["E2E Booked"]);
  await openCard(page, "E2E Booked", "Lorebook");
  await page.getByRole("button", { name: "Extract as standalone lorebook" }).click();
  await expect(cardList(page).getByText("E2E Booked lorebook", { exact: true })).toBeVisible();
  await expect(cardList(page).getByText("extracted", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Book name", { exact: true })).toHaveValue("E2E Booked lorebook");
  await expect(page.getByText("Extracted from E2E Booked.")).toBeVisible();

  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await expect(dialog.getByText("Lorebooks are written as JSON only.")).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const out = await bytesOf(await downloaded);
  expect(out.name).toBe("E2E-Booked-lorebook.v4.json");
  const lifted = liftFile(out.bytes, out.name);
  expect(lifted.kind).toBe("lorebook");
  const entries = (lifted.doc.data as JsonObject).entries as JsonObject[];
  expect(entries.map((e) => e.content)).toEqual(["The castle.", "The tower."]);
  expect(validate(lifted.doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
  // The source card is still there.
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(cardList(page).getByText("E2E Booked", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

/** Two V3 cards whose nsfw tag gives the same judgement (tags-rating:/data/rating). */
const tagged = (name: string) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name, description: "A test card.", first_mes: "Hello.", tags: ["nsfw"] } });

test("apply a decisions file exported from another card", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-first.json", tagged("E2E First")), file("e2e-second.json", tagged("E2E Second"))], ["E2E First", "E2E Second"]);
  await openCard(page, "E2E First", "Review");
  const review = page.getByRole("tabpanel", { name: "Review" });
  await review.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(review.getByText("Nothing waits for a decision.")).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await review.getByRole("button", { name: "Export decisions" }).click();
  const decisions = await bytesOf(await downloaded);
  expect(decisions.name).toBe("e2e-first.decisions.json");

  await cardList(page).getByText("E2E Second", { exact: true }).click();
  await expect(review.getByText("1 judgement waits for a decision.")).toBeVisible();
  await review.getByRole("button", { name: "Apply decisions file…" }).click();
  const dialog = page.getByRole("dialog", { name: "Apply a decisions file" });
  await expect(dialog.getByLabel("This card")).toBeChecked();
  await dialog.getByLabel("Decisions file").setInputFiles({ name: decisions.name, mimeType: "application/json", buffer: Buffer.from(decisions.bytes) });
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("Applied 1 of 1 decision to 1 card; 0 didn't match.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(review.getByText("Nothing waits for a decision.")).toBeVisible();
  await expect(review.getByText("↺ Rejected")).toBeVisible();
  expect(errors).toEqual([]);
});
