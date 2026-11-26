import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures.ts";
import { cardList, importFiles, watchErrors } from "./helpers.ts";

// Phase 13 end to end (spec §7): two AICC cards import, both listed as aicc-card → V4, and the one built from an edited
// embedded original shows its two judgements in the Review panel; in both browsers and both builds, network guarded.

const fixture = (name: string) => ({
  name,
  mimeType: "image/png",
  buffer: readFileSync(new URL(`../../../fixtures/apps/aicc/${name}`, import.meta.url)),
});

test("AICC cards import, and an edited embedded original shows its two judgements", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  // One import each, so the list order is the import order whatever the decoding speed.
  await importFiles(page, [fixture("no-original.aicc.png")], ["Wren Calder"]);
  await importFiles(page, [fixture("original-edited.aicc.png")], []);
  // Both fixtures carry the same card name, so the list is read by position.
  await expect(cardList(page).locator(".card-name")).toHaveText(["Wren Calder", "Wren Calder"]);
  await expect(cardList(page).locator(".card-form")).toHaveText(["aicc-card → V4", "aicc-card → V4"]);

  // The edited original's card has two judgements, the other card (nothing embedded) three; the list order is not
  // relied on.
  const waiting: string[] = [];
  for (const n of [0, 1]) {
    await cardList(page).locator(".card-name").nth(n).click();
    await page.getByRole("tab", { name: "Review", exact: true }).click();
    const review = page.getByRole("tabpanel", { name: "Review" });
    await expect(review.getByText(/judgements wait for a decision\./)).toBeVisible();
    waiting.push((await review.getByText(/judgements wait for a decision\./).textContent()) ?? "");
    await expect(review.locator("li.change.judgement")).toHaveCount(Number(waiting[n]!.match(/^\d+/)![0]));
  }
  expect(waiting.sort()).toEqual(["2 judgements wait for a decision.", "3 judgements wait for a decision."]);
  expect(errors).toEqual([]);
});
