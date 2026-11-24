import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CardList } from "../src/list/CardList.tsx";
import { ImportZone } from "../src/list/ImportZone.tsx";
import { pickFolderFiles } from "../src/list/folder.ts";
import { openWorkspace, renderWithWorkspace } from "./helpers.tsx";

// Phase 7 §2.4 in the web app: the items of a multi-item file are listed "from ‹file›"; the new imports are offered.
// Not new URL(…, import.meta.url): Vite would turn that into an asset URL.
const APPS = join(dirname(fileURLToPath(import.meta.url)), "../../../fixtures/apps/");
const fixture = (path: string): File => new File([readFileSync(APPS + path)], path.slice(path.lastIndexOf("/") + 1));

describe("the card list", () => {
  test("items of a multi-item file show the file they come from; a single-item file's card doesn't", async () => {
    const workspace = await openWorkspace();
    for (const path of ["voxta/harbour.voxpkg", "agnai/character-wpp.json"]) {
      const file = fixture(path);
      await workspace.importFiles([{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }]);
    }
    await renderWithWorkspace(workspace, <CardList />);
    await screen.findByText("Mira", { exact: true });
    const row = (name: string) => screen.getByText(name, { exact: true }).closest("button")!;
    expect(row("Mira").querySelector(".card-form")!.textContent).toBe("voxta-character → V4 · from harbour.voxpkg");
    expect(row("Tomas").querySelector(".card-form")!.textContent).toBe("voxta-character → V4 · from harbour.voxpkg");
    expect(row("Saltmarsh").querySelector(".card-form")!.textContent).toBe("voxta-book → V4 · lorebook · from harbour.voxpkg");
    expect(row("Mira's memories").querySelector(".card-form")!.textContent).toBe("voxta-book → V4 · lorebook · from harbour.voxpkg");
    expect(row("Ash").querySelector(".card-form")!.textContent).toBe("agnai-character → V4");
  });
});

describe("the import zone", () => {
  test("offers .risum, .voxpkg and .zip beside the card files", async () => {
    await renderWithWorkspace(await openWorkspace(), <ImportZone />);
    expect((screen.getByTestId("import-input") as HTMLInputElement).accept)
      .toBe(".json,.png,.apng,.charx,.risum,.voxpkg,.zip,application/json,image/png");
  });

  test("a package imports one card per item; importing it again names each item already here", async () => {
    const workspace = await openWorkspace();
    await renderWithWorkspace(workspace, <ImportZone />);
    const user = userEvent.setup();
    await user.upload(screen.getByTestId("import-input"), [fixture("voxta/harbour.voxpkg")]);
    await expect.poll(async () => (await workspace.summaries()).length).toBe(4);
    await user.upload(screen.getByTestId("import-input"), [fixture("voxta/harbour.voxpkg")]);
    const problems = await screen.findByRole("list", { name: "Import problems" });
    expect(within(problems).getAllByRole("listitem").map((li) => li.querySelector("span:not([aria-hidden])")!.textContent)).toEqual([
      "harbour.voxpkg (Mira) is already in the workspace",
      "harbour.voxpkg (Tomas) is already in the workspace",
      "harbour.voxpkg (Saltmarsh) is already in the workspace",
      "harbour.voxpkg (Mira's memories) is already in the workspace",
    ]);
  });

  test("a loose Voxta export .zip picked through the import input imports its items (pins existing behaviour)", async () => {
    const workspace = await openWorkspace();
    await renderWithWorkspace(workspace, <ImportZone />);
    await userEvent.setup().upload(screen.getByTestId("import-input"), [fixture("voxta/harbour-export.zip")]);
    await expect.poll(async () => (await workspace.summaries()).length).toBe(4);
    expect((await workspace.summaries()).map((x) => x.name).sort()).toEqual(["Mira", "Mira's memories", "Saltmarsh", "Tomas"]);
  });

  test("a folder import picks up .risum and .voxpkg files, but not other zips", () => {
    const files = ["lib/a.risum", "lib/b.voxpkg", "lib/c.zip", "lib/d.json"].map((path) => ({ path, file: new File(["x"], path.slice(4)) }));
    const pick = pickFolderFiles(files);
    expect(pick.cards.map((f) => f.name)).toEqual(["a.risum", "b.voxpkg", "d.json"]);
    expect(pick.skipped).toBe(1);
  });
});
