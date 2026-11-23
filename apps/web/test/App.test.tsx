import { describe, expect, test } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CORE_VERSION, getAt } from "@ccedit/core";
import { App } from "../src/App.tsx";
import { MEMORY_BANNER } from "../src/banners/StorageBanner.tsx";
import { formatBytes } from "../src/layout/StatusBar.tsx";
import { encode, importCard, openWorkspace, testLock, v1Card, v2Card } from "./helpers.tsx";

async function setup() {
  const workspace = await openWorkspace();
  const user = userEvent.setup();
  render(<App workspace={workspace} lock={testLock()} />);
  // The lock settles (this tab is the only one, so it becomes the editor) and Import is enabled.
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
  return { workspace, user };
}

const file = (name: string, v: unknown) => new File([encode(v) as Uint8Array<ArrayBuffer>], name, { type: "application/json" });
const cards = () => screen.getByRole("list", { name: "Cards" });

describe("shell", () => {
  test("Import takes several files; each card is a row with source form and badges", async () => {
    const { user } = await setup();
    await user.upload(screen.getByTestId("import-input"), [file("aria.json", v2Card()), file("bob.json", v1Card("Bob"))]);
    const list = await screen.findByRole("list", { name: "Cards" });
    await within(list).findByText("Aria");
    expect(within(list).getByText("Bob")).toBeTruthy();
    expect(within(list).getByText("v2 → V4")).toBeTruthy();
    expect(within(list).getByText("v1 → V4")).toBeTruthy();
    expect(within(list).getByText(/1 to review/)).toBeTruthy();
  });

  test("a file that fails and a duplicate each get a dismissible row; the others import", async () => {
    const { user } = await setup();
    await user.upload(screen.getByTestId("import-input"), [file("aria.json", v2Card())]);
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria");
    await user.upload(screen.getByTestId("import-input"), [
      new File(["{ not json"], "bad.json", { type: "application/json" }),
      file("copy-of-aria.json", v2Card()),
    ]);
    const problems = await screen.findByRole("list", { name: "Import problems" });
    const rows = within(problems).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toMatch(/^✖ bad\.json couldn't be imported: /);
    expect(rows[1]!.textContent).toContain("copy-of-aria.json is already in the workspace");
    await user.click(screen.getByRole("button", { name: "Dismiss bad.json" }));
    expect(within(problems).getAllByRole("listitem")).toHaveLength(1);
    expect(within(cards()).getAllByRole("listitem")).toHaveLength(1);
  });

  test("pasting card JSON outside a field imports it as pasted.json", async () => {
    const { user, workspace } = await setup();
    await user.paste(JSON.stringify(v2Card({ name: "Pasty" })));
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Pasty");
    const [summary] = await workspace.summaries();
    expect((await workspace.original(summary!.id))?.fileName).toBe("pasted.json");
  });

  test("filters: search by name and creator, needs review, source form", async () => {
    const { user, workspace } = await setup();
    await importCard(workspace, v2Card(), "aria.json");
    await importCard(workspace, v1Card("Bob"), "bob.json");
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Bob");
    const names = () => within(cards()).getAllByRole("listitem").map((li) => li.querySelector(".card-name")?.textContent);

    const search = screen.getByRole("searchbox", { name: "Search name or creator" });
    await user.type(search, "SAM"); // Aria's creator, any case
    expect(names()).toEqual(["Aria"]);
    await user.clear(search);
    await user.type(search, "bo");
    expect(names()).toEqual(["Bob"]);
    await user.clear(search);
    await user.click(screen.getByRole("checkbox", { name: "Needs review" }));
    expect(names()).toEqual(["Aria"]);
    await user.click(screen.getByRole("checkbox", { name: "Needs review" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Source form" }), "v1");
    expect(names()).toEqual(["Bob"]);
  });

  test("Remove… confirms, naming the cards, and removes only the workspace copies", async () => {
    const { user, workspace } = await setup();
    await importCard(workspace, v2Card(), "aria.json");
    await importCard(workspace, v1Card("Bob"), "bob.json");
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Bob");
    await user.click(screen.getByRole("checkbox", { name: "Select Aria" }));
    await user.click(screen.getByRole("button", { name: "Remove…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Remove this card?");
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Aria"]);
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(cards()).queryByText("Aria")).toBeNull());
    expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Bob"]);
  });

  test("Ctrl+Z / Shift+Ctrl+Z undo and redo the selected card's last edit", async () => {
    const { user, workspace } = await setup();
    const id = await importCard(workspace, v2Card());
    await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
    const name = async () => getAt((await workspace.card(id))!.card, "/data/name");
    await workspace.edit(id, [{ op: "add", path: "/data/name", value: "Changed" }], "Rename");
    await user.keyboard("{Control>}z{/Control}");
    await waitFor(async () => expect(await name()).toBe("Aria"));
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(async () => expect(await name()).toBe("Changed"));
  });

  describe("undo keys and focus", () => {
    async function withEdit() {
      const { user, workspace } = await setup();
      const id = await importCard(workspace, v2Card());
      await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
      await workspace.edit(id, [{ op: "add", path: "/data/name", value: "Changed" }], "Rename");
      const name = async () => getAt((await workspace.card(id))!.card, "/data/name");
      // Records whether the page's handler claimed the key (a later listener sees defaultPrevented).
      const claimed: boolean[] = [];
      const record = (e: KeyboardEvent) => { if (e.key === "z") claimed.push(e.defaultPrevented); };
      window.addEventListener("keydown", record);
      return { user, name, claimed, stop: () => window.removeEventListener("keydown", record) };
    }

    test("Ctrl+Z in the search box is left to the browser", async () => {
      const { user, name, claimed, stop } = await withEdit();
      await user.click(screen.getByRole("searchbox", { name: "Search name or creator" }));
      await user.keyboard("{Control>}z{/Control}");
      stop();
      expect(claimed).toEqual([false]);
      expect(await name()).toBe("Changed");
    });

    test("Ctrl+Z in an input inside a [data-path] field undoes the card's last edit", async () => {
      const { user, name } = await withEdit();
      const wrapper = document.createElement("div");
      wrapper.dataset.path = "/data/name";
      const field = document.createElement("input");
      wrapper.append(field);
      document.body.append(wrapper);
      field.focus();
      await user.keyboard("{Control>}z{/Control}");
      await waitFor(async () => expect(await name()).toBe("Aria"));
      wrapper.remove();
    });

    test("Ctrl+Z after ticking a card checkbox undoes the card edit", async () => {
      const { user, name } = await withEdit();
      await user.click(await screen.findByRole("checkbox", { name: "Select Changed" }));
      await user.keyboard("{Control>}z{/Control}");
      await waitFor(async () => expect(await name()).toBe("Aria"));
    });
  });

  test("the page is titled Character Card Editor and the status bar shows the core version", async () => {
    await setup();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Character Card Editor");
    expect(screen.getByTestId("core-version").textContent).toBe(`core ${CORE_VERSION}`);
  });

  test("memory mode shows the persistent banner; the status bar shows storage used", async () => {
    await setup();
    expect(screen.getByText(MEMORY_BANNER)).toBeTruthy();
    expect(screen.getByRole("contentinfo").textContent).toMatch(/Memory only.*Storage used: /);
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(512)).toBe("512 B");
  });

  test("the theme toggle sets data-theme and remembers the choice under ccedit-theme", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("button", { name: "Theme: system" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("ccedit-theme")).toBe("light");
    await user.click(screen.getByRole("button", { name: "Theme: light" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Theme: dark" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem("ccedit-theme")).toBeNull();
  });
});
