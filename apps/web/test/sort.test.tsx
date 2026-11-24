import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryStore, Workspace, type CardSummary } from "@ccedit/workspace";
import { CardList } from "../src/list/CardList.tsx";
import { DEFAULT_SORT, NO_FILTER, filterSummaries, loadSort, saveSort, sortSummaries, type SortKey } from "../src/list/filter.ts";
import { importCard, renderReadOnly, renderWithWorkspace, v1Card, v2Card } from "./helpers.tsx";

const s = (id: string, over: Partial<CardSummary> = {}): CardSummary => ({
  id, kind: "card", name: id, creator: "", form: "v2", pending: 0, errors: 0, updatedAt: "2026-11-01T00:00:00.000Z", hasImage: false, ...over,
});
const ids = (list: readonly CardSummary[]) => list.map((x) => x.id);

describe("sortSummaries", () => {
  test("edited: newest first, ties by name then id", () => {
    const list = [
      s("a", { name: "Bea", updatedAt: "2026-11-01T00:00:00.000Z" }),
      s("b", { name: "Ann", updatedAt: "2026-11-03T00:00:00.000Z" }),
      s("d", { name: "Cid", updatedAt: "2026-11-02T00:00:00.000Z" }),
      s("c", { name: "Cid", updatedAt: "2026-11-02T00:00:00.000Z" }),
    ];
    expect(ids(sortSummaries(list, "edited"))).toEqual(["b", "c", "d", "a"]);
  });

  test("name (the default, today's order): A–Z ignoring case and accents, numbers in number order, ties by id", () => {
    expect(DEFAULT_SORT).toBe("name");
    const list = [s("1", { name: "card 10" }), s("2", { name: "Card 9" }), s("3", { name: "Élan" }), s("4", { name: "elan" }), s("0", { name: "zed" })];
    expect(ids(sortSummaries(list, "name"))).toEqual(["2", "1", "3", "4", "0"]);
  });

  test("creator: A–Z, cards with no creator last, ties by name", () => {
    const list = [s("a", { name: "A", creator: "" }), s("b", { name: "B", creator: "zoe" }), s("c", { name: "C", creator: "Amy" }),
      s("d", { name: "D", creator: "  " }), s("e", { name: "E", creator: "amy" })];
    expect(ids(sortSummaries(list, "creator"))).toEqual(["c", "e", "b", "a", "d"]);
  });

  test("problems: most errors first, then most pending judgements, then name", () => {
    const list = [s("a", { name: "A" }), s("b", { name: "B", pending: 3 }), s("c", { name: "C", errors: 1 }),
      s("d", { name: "D", errors: 1, pending: 2 }), s("e", { name: "E", errors: 4 })];
    expect(ids(sortSummaries(list, "problems"))).toEqual(["e", "d", "c", "b", "a"]);
  });

  test("form: by source form, then name", () => {
    const list = [s("a", { name: "Z", form: "v3" }), s("b", { name: "Y", form: "v1" }), s("c", { name: "X", form: "v3" }), s("d", { name: "W", form: "lorebook-v2" })];
    expect(ids(sortSummaries(list, "form"))).toEqual(["d", "b", "c", "a"]);
  });

  test("does not change its input, and composes with filterSummaries (filter, then sort)", () => {
    const list = [s("a", { name: "Bea", creator: "x" }), s("b", { name: "Ann", creator: "y" }), s("c", { name: "Al", creator: "x" })];
    const before = ids(list);
    const shown = sortSummaries(filterSummaries(list, { ...NO_FILTER, search: "x" }), "name");
    expect(ids(shown)).toEqual(["c", "a"]);
    expect(ids(list)).toEqual(before);
    expect(sortSummaries([], "name")).toEqual([]);
  });

  test("an unknown key sorts as the default", () => {
    const list = [s("b", { name: "Bo", updatedAt: "2026-11-01T00:00:00.000Z" }), s("a", { name: "Al", updatedAt: "2026-11-02T00:00:00.000Z" })];
    expect(ids(sortSummaries(list, "nonsense" as SortKey))).toEqual(["a", "b"]);
  });
});

describe("the sort choice in localStorage", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  test("missing or unknown reads as the default; a saved key reads back", () => {
    expect(loadSort()).toBe("name");
    localStorage.setItem("ccedit.sort", "sideways");
    expect(loadSort()).toBe("name");
    saveSort("creator");
    expect(localStorage.getItem("ccedit.sort")).toBe("creator");
    expect(loadSort()).toBe("creator");
  });

  test("storage that throws means the default, and saving does not throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    expect(loadSort()).toBe("name");
    expect(() => saveSort("name")).not.toThrow();
  });
});

describe("the Sort select", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  /** A workspace whose clock stands where the test puts it: each import is stamped with the day it is imported on. */
  async function clocked() {
    const clock = { day: 0 };
    const workspace = await Workspace.open({ store: new MemoryStore(), now: () => `2026-11-0${clock.day}T00:00:00.000Z` });
    const add = async (card: Record<string, unknown>, file: string) => { clock.day += 1; await importCard(workspace, card, file); };
    return { workspace, add };
  }

  /** Three cards imported in the order Zed, Amy, Bob: last edited first is Bob, Amy, Zed. */
  async function three() {
    const { workspace, add } = await clocked();
    await add(v2Card({ name: "Zed", creator: "Kim" }), "zed.json");
    await add(v1Card("Amy", ""), "amy.json");
    await add(v2Card({ name: "Bob", creator: "Al" }), "bob.json");
    return workspace;
  }
  const names = () => within(screen.getByRole("list", { name: "Cards" })).getAllByText(/^(Zed|Amy|Bob)$/).map((e) => e.textContent);

  test("defaults to Name (today's order); choosing Last edited reorders and is remembered", async () => {
    const workspace = await three();
    const { unmount } = await renderWithWorkspace(workspace, <CardList />);
    const select = await screen.findByRole("combobox", { name: "Sort" });
    expect((select as HTMLSelectElement).value).toBe("name");
    expect([...(select as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Last edited", "Name", "Creator", "Problems", "Source form"]);
    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
    await userEvent.setup().selectOptions(select, "edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
    expect(localStorage.getItem("ccedit.sort")).toBe("edited");
    unmount();
    await renderWithWorkspace(workspace, <CardList />);
    expect((await screen.findByRole("combobox", { name: "Sort" }) as HTMLSelectElement).value).toBe("edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
  });

  test("creator order puts the card with no creator last; sorting composes with search", async () => {
    const workspace = await three();
    await renderWithWorkspace(workspace, <CardList />);
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByRole("combobox", { name: "Sort" }), "creator");
    await waitFor(() => expect(names()).toEqual(["Bob", "Zed", "Amy"]));
    await user.type(screen.getByRole("searchbox", { name: "Search name or creator" }), "b");
    await waitFor(() => expect(names()).toEqual(["Bob"]));
  });

  test("Problems puts the cards with the most to review first (then by name)", async () => {
    // Zed and Bob are V2 cards with a pending judgement each (the "nsfw" tag); Amy is V1 with none.
    const workspace = await three();
    await renderWithWorkspace(workspace, <CardList />);
    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Sort" }), "problems");
    await waitFor(() => expect(names()).toEqual(["Bob", "Zed", "Amy"]));
    expect(localStorage.getItem("ccedit.sort")).toBe("problems");
  });

  test("Source form groups the cards by how they were read (V1 before V2), then by name", async () => {
    const { workspace, add } = await clocked();
    await add(v1Card("Zed", ""), "zed.json");
    await add(v2Card({ name: "Amy", creator: "Kim" }), "amy.json");
    await add(v2Card({ name: "Bob", creator: "Al" }), "bob.json");
    await renderWithWorkspace(workspace, <CardList />);
    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Sort" }), "form");
    await waitFor(() => expect(names()).toEqual(["Zed", "Amy", "Bob"]));
    expect(localStorage.getItem("ccedit.sort")).toBe("form");
  });

  test("throwing storage: the default order, and choosing still works for the page", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    const workspace = await three();
    await renderWithWorkspace(workspace, <CardList />);
    const select = await screen.findByRole("combobox", { name: "Sort" });
    expect((select as HTMLSelectElement).value).toBe("name");
    await waitFor(() => expect(names()).toEqual(["Amy", "Bob", "Zed"]));
    await userEvent.setup().selectOptions(select, "edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("read-only: the Sort select stays enabled and sorts", async () => {
    const workspace = await three();
    await renderReadOnly(workspace, <CardList />);
    await waitFor(() => expect(screen.getByRole("button", { name: "New" })).toHaveProperty("disabled", true));
    const select = screen.getByRole("combobox", { name: "Sort" });
    expect(select).toHaveProperty("disabled", false);
    await userEvent.setup().selectOptions(select, "edited");
    await waitFor(() => expect(names()).toEqual(["Bob", "Amy", "Zed"]));
  });
});
