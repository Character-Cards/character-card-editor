import { describe, expect, test } from "vitest";
import { useState } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DiffEntry, JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { ReupgradeDiff } from "../src/editor/ReupgradeDiff.tsx";
import { importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };

function Harness({ id, initial }: { id: CardId; initial: DiffEntry[] }) {
  const [entries, setEntries] = useState(initial);
  return <ReupgradeDiff id={id} entries={entries} onEntries={setEntries} />;
}

const dataOf = (card: JsonObject | undefined) => card?.data as JsonObject | undefined;

describe("ReupgradeDiff", () => {
  test("shows each entry side by side, with (not set) for an absent value", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await ws.edit(id, [{ op: "add", path: "/data/nickname", value: "Nick" }], "add nickname");
    await renderWithWorkspace(ws, <Harness id={id} initial={await ws.reupgrade(id)} />);
    const item = screen.getByRole("listitem", { name: "/data/nickname" });
    expect(within(item).getByText("This card")).toBeTruthy();
    expect(within(item).getByText('"Nick"')).toBeTruthy();
    expect(within(item).getByText("Fresh upgrade")).toBeTruthy();
    expect(within(item).getByText("(not set)")).toBeTruthy();
  });

  test("Take all applies every entry as one undoable edit", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const lifted = (await ws.card(id))!.card;
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "A" }], "one");
    await ws.edit(id, [{ op: "replace", path: "/data/description", value: "B" }], "two");
    const edited = (await ws.card(id))!.card;
    const entries = await ws.reupgrade(id);
    expect(entries).toHaveLength(2);
    await renderWithWorkspace(ws, <Harness id={id} initial={entries} />);
    const takeAll = screen.getByRole<HTMLButtonElement>("button", { name: "Take all (2)" });
    await waitFor(() => expect(takeAll.disabled).toBe(false));
    await user.click(takeAll);
    expect(await screen.findByText(/No differences/)).toBeTruthy();
    expect((await ws.card(id))?.card).toEqual(lifted);
    expect(await ws.undo(id)).toBe(true);
    expect((await ws.card(id))?.card).toEqual(edited);
    expect(dataOf(edited)?.name).toBe("A");
  });

  test("an empty diff says so", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <Harness id={id} initial={await ws.reupgrade(id)} />);
    expect(screen.getByRole("status").textContent).toMatch(/^No differences/);
  });
});
