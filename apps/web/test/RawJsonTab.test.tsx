import { describe, expect, test } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JsonObject } from "@ccedit/core";
import { RawJsonTab } from "../src/editor/RawJsonTab.tsx";
import { codeView, importCard, openWorkspace, renderWithWorkspace, typeCode } from "./helpers.tsx";

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameOf = (card: JsonObject | undefined) => (card?.data as JsonObject | undefined)?.name;
const apply = () => screen.getByRole<HTMLButtonElement>("button", { name: "Apply" });

async function setup() {
  const user = userEvent.setup();
  const ws = await openWorkspace();
  const id = await importCard(ws, MINIMAL, "minimal.json");
  await renderWithWorkspace(ws, <RawJsonTab id={id} />);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit raw" }).disabled).toBe(false));
  return { user, ws, id, before: (await ws.card(id))!.card };
}

describe("RawJsonTab", () => {
  test("shows the card as formatted JSON, read-only", async () => {
    const { before } = await setup();
    const view = codeView("Card JSON");
    expect(view.state.doc.toString()).toBe(JSON.stringify(before, null, 2));
    expect(view.state.readOnly).toBe(true);
  });

  test("invalid JSON and schema errors show inline and block Apply", async () => {
    const { user, ws, id } = await setup();
    await user.click(screen.getByRole("button", { name: "Edit raw" }));
    typeCode("Card JSON (editing)", "{ not json");
    expect((await screen.findByRole("alert", { name: "Errors" })).textContent).toMatch(/Not valid JSON/);
    expect(apply().disabled).toBe(true);
    typeCode("Card JSON (editing)", JSON.stringify({ spec: "nope", data: {} }));
    await waitFor(() => expect(screen.getByRole("alert", { name: "Errors" }).textContent).toMatch(/\/spec: /));
    expect(apply().disabled).toBe(true);
    expect(nameOf((await ws.card(id))?.card)).toBe("Minimal");
  });

  test("a valid edit applies as one undoable edit", async () => {
    const { user, ws, id, before } = await setup();
    await user.click(screen.getByRole("button", { name: "Edit raw" }));
    const next = { ...before, data: { ...(before.data as JsonObject), name: "Raw name", nickname: "R" } };
    typeCode("Card JSON (editing)", JSON.stringify(next, null, 2));
    await waitFor(() => expect(apply().disabled).toBe(false));
    await user.click(apply());
    await screen.findByRole("button", { name: "Edit raw" });
    expect((await ws.card(id))?.card).toEqual(next);
    await waitFor(() => expect(codeView("Card JSON").state.doc.toString()).toBe(JSON.stringify(next, null, 2)));
    expect(await ws.undo(id)).toBe(true);
    expect((await ws.card(id))?.card).toEqual(before);
  });

  test("Cancel leaves the card unchanged", async () => {
    const { user, ws, id, before } = await setup();
    await user.click(screen.getByRole("button", { name: "Edit raw" }));
    typeCode("Card JSON (editing)", "{}");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit raw" })).toBeTruthy();
    expect((await ws.card(id))?.card).toEqual(before);
    expect(codeView("Card JSON").state.doc.toString()).toBe(JSON.stringify(before, null, 2));
  });
});
