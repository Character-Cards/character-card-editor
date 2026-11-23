import { describe, expect, test } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, parseRun, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { WorkspaceProvider, useFlushRegistry, useSelection } from "../src/state/WorkspaceContext.tsx";
import { codeView, importCard, openWorkspace, renderWithWorkspace, testLock, typeCode, v2Card } from "./helpers.tsx";

const CONTENT = "@@additional_keys a ,b\n@@depth 2\n@@myapp_x  1\n\nBody text";
const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const content0 = "/data/character_book/entries/0/content";

function card() {
  return v2Card({
    character_book: {
      entries: [
        { id: 1, keys: ["castle"], content: CONTENT, enabled: true, insertion_order: 1, extensions: {} },
        { id: 2, keys: ["tower"], comment: "the tower", content: "The tower.", enabled: false, insertion_order: 2, extensions: {} },
      ],
    },
  });
}

async function setup() {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, card());
  await renderWithWorkspace(workspace, <LorebookTab id={id} />);
  await screen.findByRole("group", { name: "Entry 1" });
  return { workspace, id, user: userEvent.setup() };
}

describe("decorator controls", () => {
  test("editing one decorator in the form changes only that line; switching views round-trips", async () => {
    const { workspace, id, user } = await setup();
    const depth = screen.getByRole("spinbutton", { name: "Depth" });
    expect((depth as HTMLInputElement).value).toBe("2");
    await user.clear(depth);
    await user.type(depth, "5");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text"));

    await user.click(screen.getByRole("button", { name: "Raw" }));
    expect(codeView("Content (raw)").state.doc.toString()).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text");
    await user.click(screen.getByRole("button", { name: "Form" }));
    expect((screen.getByRole("spinbutton", { name: "Depth" }) as HTMLInputElement).value).toBe("5");
    expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text");

    // Switching views made no edit: one undo returns the imported content.
    await workspace.undo(id);
    expect(await at(workspace, id, content0)).toBe(CONTENT);
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("an edit in the raw view shows in the form", async () => {
    const { workspace, id, user } = await setup();
    await user.click(screen.getByRole("button", { name: "Raw" }));
    typeCode("Content (raw)", "@@depth 7\n@@activate\n\nNew text");
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@depth 7\n@@activate\n\nNew text"));
    await user.click(screen.getByRole("button", { name: "Form" }));
    expect((screen.getByRole("spinbutton", { name: "Depth" }) as HTMLInputElement).value).toBe("7");
    expect((screen.getByRole("checkbox", { name: "@@activate" }) as HTMLInputElement).checked).toBe(true);
    expect(codeView("Content text").state.doc.toString()).toBe("New text"); // core bodyText: without the blank line
  });

  test("conditions are a list of @@additional_keys lines", async () => {
    const { workspace, id, user } = await setup();
    expect((screen.getByRole("textbox", { name: "Condition 1" }) as HTMLInputElement).value).toBe("a,b");
    await user.type(screen.getByRole("textbox", { name: "Add condition" }), "x, y{Enter}");
    await waitFor(async () => expect(parseRun(String(await at(workspace, id, content0))).lines.map((l) => l.raw))
      .toEqual(["@@additional_keys a ,b", "@@depth 2", "@@myapp_x  1", "@@additional_keys x,y"]));
    await user.click(screen.getByRole("button", { name: "Remove condition 1" }));
    await waitFor(async () => expect(parseRun(String(await at(workspace, id, content0))).lines.map((l) => l.raw))
      .toEqual(["@@depth 2", "@@myapp_x  1", "@@additional_keys x,y"]));
  });

  test("forcing decorators show which one is set aside", async () => {
    const { workspace, id, user } = await setup();
    await user.click(screen.getByRole("checkbox", { name: "@@dont_activate" }));
    await waitFor(async () => expect(String(await at(workspace, id, content0))).toContain("@@dont_activate"));
    await user.click(screen.getByRole("checkbox", { name: "@@activate" }));
    await waitFor(async () => expect(String(await at(workspace, id, content0))).toContain("@@activate"));
    const label = (name: RegExp) => screen.getByRole("checkbox", { name }).closest("label")!.textContent!.trim();
    await waitFor(() => expect(label(/^@@dont_activate\b(?!_)/)).toBe("@@dont_activate (set aside, V4 §9.3)"));
    expect(label(/^@@activate/)).toBe("@@activate");
  });

  test("unknown decorators are editable raw lines; text that isn't one is refused", async () => {
    const { workspace, id, user } = await setup();
    const raw = screen.getByRole("textbox", { name: "Decorator line 3" });
    expect((raw as HTMLTextAreaElement).value).toBe("@@myapp_x  1");
    await user.clear(raw);
    await user.type(raw, "@@myapp_x 2");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x 2\n\nBody text"));
    const again = screen.getByRole("textbox", { name: "Decorator line 3" });
    await user.clear(again);
    await user.type(again, "not a decorator");
    await user.tab();
    expect((await screen.findByRole("alert")).textContent).toMatch(/must start with @@/);
    expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x 2\n\nBody text");
  });
});

describe("entry list", () => {
  const titles = () => within(screen.getByRole("list", { name: "Entries" })).getAllByRole("listitem")
    .map((li) => li.querySelector(".entry-open")?.textContent);

  test("search and the enabled filter", async () => {
    const { user } = await setup();
    expect(titles()).toEqual(["castle", "the tower (disabled)"]);
    await user.type(screen.getByRole("searchbox", { name: "Search keys, comment and content" }), "body");
    expect(titles()).toEqual(["castle"]);
    await user.clear(screen.getByRole("searchbox", { name: "Search keys, comment and content" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Show" }), "disabled");
    expect(titles()).toEqual(["the tower (disabled)"]);
  });

  test("add, duplicate with a fresh id, move and delete", async () => {
    const { workspace, id, user } = await setup();
    const ids = async () => ((await at(workspace, id, "/data/character_book/entries")) as { id: Json }[]).map((e) => e.id);
    await user.click(screen.getByRole("button", { name: "Add entry" }));
    await waitFor(async () => expect(await ids()).toEqual([1, 2, "entry-3"]));
    await screen.findByRole("group", { name: "Entry entry-3" });

    await user.click(screen.getByRole("button", { name: "castle" }));
    await user.click(screen.getByRole("button", { name: "Duplicate" }));
    await waitFor(async () => expect(await ids()).toEqual([1, "entry-2", 2, "entry-3"]));
    expect(await at(workspace, id, "/data/character_book/entries/1/content")).toBe(CONTENT);

    await user.click(screen.getByRole("button", { name: "Move the tower down" }));
    await waitFor(async () => expect(await ids()).toEqual([1, "entry-2", "entry-3", 2]));
    screen.getAllByRole("button", { name: "castle" })[0]!.focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(async () => expect(await ids()).toEqual(["entry-2", 1, "entry-3", 2]));

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(await ids()).toEqual(["entry-2", "entry-3", 2]));
  });

  describe("typing within the debounce, then another action, keeps the typed text", () => {
    const typedFirst = async (action: (user: ReturnType<typeof userEvent.setup>) => Promise<void>) => {
      const { workspace, id, user } = await setup();
      await user.click(screen.getByRole("button", { name: "Raw" }));
      typeCode("Content (raw)", "@@depth 2\n\nTyped body");
      await action(user);
      await waitFor(async () => expect(((await at(workspace, id, "/data/character_book/entries")) as { content: Json }[]).some((e) => e.content === "@@depth 2\n\nTyped body")).toBe(true));
      return { workspace, id };
    };
    const entries = async (workspace: Workspace, id: CardId) => (await at(workspace, id, "/data/character_book/entries")) as { id: Json; content: Json }[];

    test("reorder", async () => {
      const { workspace, id } = await typedFirst((user) => user.click(screen.getByRole("button", { name: "Move the tower up" })));
      await waitFor(async () => expect((await entries(workspace, id)).map((e) => e.id)).toEqual([2, 1]));
      expect((await entries(workspace, id))[1]!.content).toBe("@@depth 2\n\nTyped body");
    });
    test("add", async () => {
      const { workspace, id } = await typedFirst((user) => user.click(screen.getByRole("button", { name: "Add entry" })));
      await waitFor(async () => expect((await entries(workspace, id)).length).toBe(3));
      expect((await entries(workspace, id))[0]!.content).toBe("@@depth 2\n\nTyped body");
    });
    test("duplicate", async () => {
      const { workspace, id } = await typedFirst((user) => user.click(screen.getByRole("button", { name: "Duplicate" })));
      await waitFor(async () => expect((await entries(workspace, id)).length).toBe(3));
      const es = await entries(workspace, id);
      expect([es[0]!.content, es[1]!.content]).toEqual(["@@depth 2\n\nTyped body", "@@depth 2\n\nTyped body"]);
    });
    test("delete removes the selected entry; the pending text is not written back over the list", async () => {
      const { workspace, id, user } = await setup();
      await user.click(screen.getByRole("button", { name: "Raw" }));
      typeCode("Content (raw)", "@@depth 2\n\nTyped body");
      await user.click(screen.getByRole("button", { name: "Delete" }));
      await waitFor(async () => expect((await entries(workspace, id)).map((e) => e.id)).toEqual([2]));
      await new Promise((r) => setTimeout(r, 700));
      expect((await entries(workspace, id)).map((e) => e.id)).toEqual([2]);
    });
    test("a decorator control in the form", async () => {
      const { workspace, id, user } = await setup();
      typeCode("Content text", "Typed fast");
      const depth = screen.getByRole("spinbutton", { name: "Depth" });
      await user.clear(depth);
      await user.type(depth, "9");
      await user.tab();
      await waitFor(async () => expect((await entries(workspace, id))[0]!.content).toBe("@@additional_keys a ,b\n@@depth 9\n@@myapp_x  1\n\nTyped fast"));
    });
  });

  test("book settings write under data.character_book", async () => {
    const { workspace, id, user } = await setup();
    await user.type(screen.getByRole("spinbutton", { name: "Scan depth" }), "4");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/scan_depth")).toBe(4));
    await user.selectOptions(screen.getByRole("combobox", { name: "Recursive scanning" }), "no");
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/recursive_scanning")).toBe(false));
  });
});

describe("lorebook files and selection", () => {
  test("a standalone lorebook edits /data/entries and has only Lorebook, Raw JSON and Original", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, { spec: "lorebook_v3", data: { name: "World", entries: [{ id: 5, keys: ["sea"], content: "Salt.", enabled: true, insertion_order: 0, extensions: {} }], extensions: {} } }, "world.json");
    await renderWithWorkspace(workspace, <EditorTabs id={id} />);
    await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Lorebook", "Raw JSON", "Original"]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add entry" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/entries")) as { id: Json }[]).map((e) => e.id)).toEqual([5, "entry-2"]));
  });

  test("opening a field inside an entry selects that entry and focuses the field", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, card());
    function Open() {
      const s = useSelection();
      return <button type="button" onClick={() => s.openField(id, "lorebook", "/data/character_book/entries/1/keys")}>open</button>;
    }
    await renderWithWorkspace(workspace, <><Open /><EditorTabs id={id} /></>);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "open" }));
    await screen.findByRole("group", { name: "Entry 2" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove tower"));
  });
});

describe("uncommitted text in list, raw-line and number fields", () => {
  function FlushButton() {
    const { flush } = useFlushRegistry();
    return <button type="button" onClick={() => void flush()}>flush now</button>;
  }
  const change = (name: string, value: string, role: "textbox" | "spinbutton" = "textbox") =>
    fireEvent.change(screen.getByRole(role, { name }), { target: { value } });
  const content = (ws: Workspace, id: CardId) => at(ws, id, content0);

  test("a flush without blur commits a typed condition, exclude keys, raw line and number", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, card());
    await renderWithWorkspace(workspace, <><LorebookTab id={id} /><FlushButton /></>);
    await screen.findByRole("group", { name: "Entry 1" });
    const user = userEvent.setup();

    change("Condition 1", "p,q");
    await user.click(screen.getByRole("button", { name: "flush now" }));
    await waitFor(async () => expect(await content(workspace, id)).toBe("@@additional_keys p,q\n@@depth 2\n@@myapp_x  1\n\nBody text"));

    change("Exclude keys (any)", "z");
    await user.click(screen.getByRole("button", { name: "flush now" }));
    await waitFor(async () => expect(String(await content(workspace, id))).toContain("@@exclude_keys z"));

    change("Decorator line 3", "@@myapp_x 5");
    await user.click(screen.getByRole("button", { name: "flush now" }));
    await waitFor(async () => expect(String(await content(workspace, id))).toContain("@@myapp_x 5"));

    change("Depth", "8", "spinbutton");
    await user.click(screen.getByRole("button", { name: "flush now" }));
    await waitFor(async () => expect(String(await content(workspace, id))).toContain("@@depth 8"));

    change("Scan depth", "6", "spinbutton");
    await user.click(screen.getByRole("button", { name: "flush now" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/scan_depth")).toBe(6));
  });

  test("the drafts are dropped, not committed, when the lock goes read-only", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, card());
    const name = `ccedit-lock-lb-drop-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={workspace} lock={mine}><LorebookTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await screen.findByRole("group", { name: "Entry 1" });
    change("Condition 1", "p,q");
    change("Depth", "8", "spinbutton");
    change("Scan depth", "6", "spinbutton");
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Condition 1" }) as HTMLInputElement).value).toBe("a,b"));
    expect((screen.getByRole("spinbutton", { name: "Depth" }) as HTMLInputElement).value).toBe("2");
    await new Promise((r) => setTimeout(r, 700));
    expect(await content(workspace, id)).toBe(CONTENT);
    expect(await at(workspace, id, "/data/character_book/scan_depth")).toBeUndefined();
  });
});

describe("refused and stale edits", () => {
  test("refused decorator text stays in the field; a stale form never writes into another entry", async () => {
    const { workspace, id, user } = await setup();
    const add = screen.getByRole("textbox", { name: "Add decorator line" });
    await user.type(add, "not a decorator");
    await user.tab();
    expect((await screen.findByRole("alert")).textContent).toMatch(/must start with @@/);
    expect((screen.getByRole("textbox", { name: "Add decorator line" }) as HTMLInputElement).value).toBe("not a decorator");
    expect(await at(workspace, id, content0)).toBe(CONTENT);

    // The entry list changes under the form (another action reorders), then a stale control is used.
    const depth = screen.getByRole("spinbutton", { name: "Depth" });
    await workspace.edit(id, [
      { op: "remove", path: "/data/character_book/entries/0" },
      { op: "add", path: "/data/character_book/entries/1", value: { id: 1, keys: ["castle"], content: CONTENT, enabled: true, insertion_order: 1, extensions: {} } },
    ], "reorder");
    const tower = await at(workspace, id, content0);
    expect(tower).toBe("The tower.");
    fireEvent.change(depth, { target: { value: "9" } });
    await user.tab();
    await new Promise((r) => setTimeout(r, 100));
    expect(await at(workspace, id, content0)).toBe("The tower.");
  });
});

describe("direct guards of the decorator form", () => {
  test("a valid decorator line is added and the input cleared only then", async () => {
    const { workspace, id, user } = await setup();
    const add = screen.getByRole("textbox", { name: "Add decorator line" });
    await user.type(add, "@@zed 1");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x  1\n@@zed 1\n\nBody text"));
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Add decorator line" }) as HTMLInputElement).value).toBe(""));
  });

  const guarded = async (path: string, entryId: Json | undefined, entries: unknown[]) => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card({ character_book: { entries } }));
    const before = JSON.stringify((await workspace.card(id))!.card);
    const { DecoratorControls } = await import("../src/editor/lorebook/DecoratorControls.tsx");
    const user = userEvent.setup();
    await renderWithWorkspace(workspace, <DecoratorControls id={id} path={path} entryId={entryId} content="" useRegex={false} readOnly={false} />);
    await user.type(screen.getByRole("spinbutton", { name: "Depth" }), "4");
    await user.tab();
    return { workspace, id, before };
  };
  const one = { id: 1, keys: ["a"], content: "x", enabled: true, insertion_order: 0, extensions: {} };

  test("a moved entry (different id) is not written to", async () => {
    const { workspace, id, before } = await guarded("/data/character_book/entries/0/content", 99, [one]);
    expect((await screen.findByRole("alert")).textContent).toMatch(/moved/);
    expect(JSON.stringify((await workspace.card(id))!.card)).toBe(before);
  });

  test("a removed entry (no object at the path) is not written to", async () => {
    const { workspace, id, before } = await guarded("/data/character_book/entries/5/content", undefined, [one]);
    expect((await screen.findByRole("alert")).textContent).toMatch(/gone/);
    expect(JSON.stringify((await workspace.card(id))!.card)).toBe(before);
  });

  test("an existing entry without content takes the edit", async () => {
    const { workspace, id } = await guarded("/data/character_book/entries/0/content", 7, [{ id: 7, keys: ["a"], enabled: true, insertion_order: 0, extensions: {} }]);
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/content")).toBe("@@depth 4"));
  });
});
