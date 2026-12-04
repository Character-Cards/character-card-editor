import { describe, expect, test } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { CharacterTab } from "../src/editor/CharacterTab.tsx";
import { GreetingsTab } from "../src/editor/GreetingsTab.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, typeCode, v2Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

async function setup(ui: (id: CardId) => ReactNode) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v2Card());
  await renderWithWorkspace(workspace, ui(id));
  return { workspace, id, user: userEvent.setup() };
}

describe("Character tab", () => {
  test("typing in Name is one edit per burst, undone in one step", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    const name = await screen.findByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Bella");
    await waitFor(async () => expect(await at(workspace, id, "/data/name")).toBe("Bella"));
    expect(workspace.canUndo(id)).toBe(true);
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/name")).toBe("Aria");
    expect(workspace.canUndo(id)).toBe(false);
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Aria"));
  }, 20_000);

  test("long text fields are CodeFields writing their V4 path", async () => {
    const { workspace, id } = await setup((id) => <CharacterTab id={id} />);
    await screen.findByRole("textbox", { name: "Example messages" });
    typeCode("Example messages", "<START>\n{{user}}: hi");
    await waitFor(async () => expect(await at(workspace, id, "/data/mes_example")).toBe("<START>\n{{user}}: hi"));
    expect(screen.getByRole("textbox", { name: "Description" }).textContent).toBe("Desc of {{char}}");
  });

  test("tags are chips: Enter adds, × removes", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Add to Tags" }), "brave{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/tags")).toEqual(["nsfw", "fantasy", "brave"]));
    await user.click(await screen.findByRole("button", { name: "Remove nsfw" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/tags")).toEqual(["fantasy", "brave"]));
  });

  test("an empty nickname removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    const nick = await screen.findByRole("textbox", { name: "Nickname" });
    await user.type(nick, "Ari");
    await waitFor(async () => expect(await at(workspace, id, "/data/nickname")).toBe("Ari"));
    await user.clear(nick);
    await waitFor(async () => expect(await at(workspace, id, "/data/nickname")).toBeUndefined());
  });
});

describe("Greetings tab", () => {
  test("Alt+Down on a handle moves the greeting, as one undoable edit", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    const handle = await screen.findByRole("button", { name: /^Move alternate greeting 1/ });
    handle.focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two", "Alt one"]));
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Move alternate greeting 2/));
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt one", "Alt two"]);
  });

  test("dragging a greeting onto another moves it there", async () => {
    const { workspace, id } = await setup((id) => <GreetingsTab id={id} />);
    const list = await screen.findByRole("region", { name: "Alternate greetings" });
    const items = list.querySelectorAll<HTMLElement>(".greeting");
    fireEvent.dragStart(items[1]!);
    fireEvent.dragOver(items[0]!);
    fireEvent.drop(items[0]!);
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two", "Alt one"]));
  });

  test("Make first swaps the greeting with the first message", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    const list = await screen.findByRole("region", { name: "Alternate greetings" });
    await user.click(within(list).getAllByRole("button", { name: "Make first" })[1]!);
    await waitFor(async () => expect(await at(workspace, id, "/data/first_mes")).toBe("Alt two"));
    expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt one", "Hello {{user}}"]);
  });

  test("Add and Delete", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    await user.click(await screen.findByRole("button", { name: "Add group-only greeting" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/group_only_greetings")).toEqual([""]));
    await user.click(await screen.findByRole("button", { name: "Delete alternate greeting 1" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two"]));
  });
});

describe("Greetings: structural edits keep pending typing", () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const region = async () => screen.findByRole("region", { name: "Alternate greetings" });

  test("move", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    await region();
    typeCode("Alternate greetings 1", "Typed");
    screen.getByRole("button", { name: /^Move alternate greeting 1/ }).focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two", "Typed"]));
  });

  test("make first with a pending burst in the chosen alternate", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    const list = await region();
    typeCode("Alternate greetings 2", "Typed");
    await user.click(within(list).getAllByRole("button", { name: "Make first" })[1]!);
    await waitFor(async () => expect(await at(workspace, id, "/data/first_mes")).toBe("Typed"));
    expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt one", "Hello {{user}}"]);
  });

  test("make another first while First message has a pending burst", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    const list = await region();
    typeCode("First message", "Typed first");
    await user.click(within(list).getAllByRole("button", { name: "Make first" })[0]!);
    await waitFor(async () => expect(await at(workspace, id, "/data/first_mes")).toBe("Alt one"));
    expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Typed first", "Alt two"]);
  });

  test("delete a different item keeps the typed text", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    await region();
    typeCode("Alternate greetings 2", "Typed");
    await user.click(screen.getByRole("button", { name: "Delete alternate greeting 1" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Typed"]));
    await sleep(0);
  });
});

describe("Read-only and pending chips", () => {
  test("Greetings controls are disabled while another tab edits", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    const name = `ccedit-lock-ro-${Math.random()}`;
    const { testLock } = await import("./helpers.tsx");
    const { render } = await import("@testing-library/react");
    const { WorkspaceProvider } = await import("../src/state/WorkspaceContext.tsx");
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={workspace} lock={mine}><GreetingsTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => {
      for (const b of screen.getAllByRole("button", { name: /^(Move|Delete|Add|Make first)/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByRole("textbox", { name: "First message" }).getAttribute("contenteditable")).toBe("false");
      expect(document.querySelectorAll('.greeting[draggable="true"]').length).toBe(0);
    });
  });

  test("a typed, uncommitted tag is committed by a flush (card switch) and not lost", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Add to Tags" }), "pending");
    await user.click(screen.getByRole("textbox", { name: "Name" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/tags")).toEqual(["nsfw", "fantasy", "pending"]));
  });
});

describe("Editor tabs", () => {
  function OpenButton({ id, path }: { id: CardId; path: string }) {
    const selection = useSelection();
    return <button type="button" onClick={() => selection.openField(id, "greetings", path)}>open</button>;
  }

  test("a card has its tabs; openField switches tab and focuses the field", async () => {
    const { id, user } = await setup((id) => (<><OpenButton id={id} path="/data/alternate_greetings/1" /><EditorTabs id={id} /></>));
    await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(EXPECTED_TABS);
    await user.click(screen.getByRole("button", { name: "open" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Greetings" }).getAttribute("aria-selected")).toBe("true"));
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Move alternate greeting 2 (Alt+Up / Alt+Down)"));
    void id;
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Assets", "Scripts", "Variables", "Locales", "Meta & rating", "Picture", "Voice", "Raw JSON", "Original"];
