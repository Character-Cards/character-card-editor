import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

// The three confirm dialogs phase 2 tested only in components (phase 3 spec §6), end to end in both browsers and
// both builds. The `netViolations` fixture guards every test's context.

/** A V3 JSON card whose nsfw tag gives exactly one judgement (tags-rating:/data/rating). */
const TAGS = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "E2E Tags", description: "A test card.", first_mes: "Hello.", tags: ["nsfw"] } };
const BOOK = { spec: "lorebook_v3", data: { name: "E2E Book", entries: [{ keys: ["castle"], content: "A castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} } };
const PLAIN = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "E2E Plain", description: "Nothing to judge.", first_mes: "Hi." } };
const file = (name: string, value: unknown) => ({ name, mimeType: "application/json", buffer: json(value) });

test("Finish review asks first: Cancel keeps the review; Export decisions and finish downloads them and ends it", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-tags.json", TAGS)], ["E2E Tags"]);
  await openCard(page, "E2E Tags", "Review");
  const review = page.getByRole("tabpanel", { name: "Review" });
  await review.getByRole("button", { name: "Reject", exact: true }).click();
  const finish = review.getByRole("button", { name: "Finish review" });
  await expect(finish).toBeEnabled();

  await finish.click();
  let dialog = page.getByRole("dialog", { name: "Finish the review?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(review.getByText("The nsfw tag was read as rating: adult.", { exact: false })).toBeVisible();

  await finish.click();
  dialog = page.getByRole("dialog", { name: "Finish the review?" });
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export decisions and finish" }).click();
  const decisions = await bytesOf(await downloaded);
  expect(decisions.name).toBe("e2e-tags.decisions.json");
  const parsed = JSON.parse(Buffer.from(decisions.bytes).toString("utf8")) as { tool: string; version: number; decisions: Record<string, unknown> };
  expect([parsed.tool, parsed.version]).toEqual(["ccedit", 1]);
  expect(Object.values(parsed.decisions)).toEqual([{ kind: "reject" }]);
  await expect(dialog).toHaveCount(0);
  await expect(review.getByText("The review of this card is finished.", { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Reset asks first: Cancel keeps the edit; Reset card lifts the original again", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-plain.json", PLAIN)], ["E2E Plain"]);
  await openCard(page, "E2E Plain", "Character");
  await page.getByLabel("Name", { exact: true }).fill("E2E Renamed");
  await expect(cardList(page).getByText("E2E Renamed", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Original", exact: true }).click();
  await page.getByRole("button", { name: "Reset…" }).click();
  let dialog = page.getByRole("dialog", { name: "Reset this card?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cardList(page).getByText("E2E Renamed", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Reset…" }).click();
  dialog = page.getByRole("dialog", { name: "Reset this card?" });
  await dialog.getByRole("button", { name: "Reset card" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cardList(page).getByText("E2E Plain", { exact: true })).toBeVisible();
  await expect(cardList(page).getByText("E2E Renamed", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a restore conflict asks per card: Keep both, Cancel and Replace each do what they say", async ({ page, appUrl }, info) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-book.json", BOOK), file("e2e-plain.json", PLAIN), file("e2e-tags.json", TAGS)], ["E2E Book", "E2E Plain", "E2E Tags"]);
  const backupPath = info.outputPath("backup.zip");
  const downloaded = page.waitForEvent("download");
  await actions(page).getByRole("button", { name: "Back up workspace" }).click();
  await (await downloaded).saveAs(backupPath);

  await openCard(page, "E2E Tags", "Character");
  await page.getByLabel("Name", { exact: true }).fill("E2E Changed");
  await expect(cardList(page).getByText("E2E Changed", { exact: true })).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await actions(page).getByRole("button", { name: "Restore…" }).click();
  await (await chooser).setFiles(backupPath);
  // The backup lists its cards by name: Book, Plain, Tags. Each clash asks on its own.
  const answers: [string, string][] = [["E2E Book", "Keep both"], ["E2E Plain", "Cancel"], ["E2E Tags", "Replace"]];
  for (const [name, answer] of answers) {
    const dialog = page.getByRole("dialog", { name: "This card is already here" });
    await expect(dialog).toContainText(`“${name}”`);
    await dialog.getByRole("button", { name: answer, exact: true }).click();
    await expect(dialog.getByText(`“${name}”`)).toHaveCount(0);
  }
  await expect(page.getByText("Restored 2 cards.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Restore failures" })).toContainText("E2E Plain");
  await expect(page.getByRole("list", { name: "Restore failures" })).toContainText("cancelled: dismissed");
  const cards = cardList(page);
  await expect(cards.getByText("E2E Book", { exact: true })).toHaveCount(2);
  await expect(cards.getByText("E2E Plain", { exact: true })).toHaveCount(1);
  await expect(cards.getByText("E2E Tags", { exact: true })).toHaveCount(1);
  await expect(cards.getByText("E2E Changed", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
