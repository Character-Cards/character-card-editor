import { beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JsonObject } from "@ccedit/core";
import { download } from "../src/download.ts";
import { OriginalTab } from "../src/editor/OriginalTab.tsx";
import { encode, importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameOf = (card: JsonObject | undefined) => (card?.data as JsonObject | undefined)?.name;
const rename = (name: string) => [{ op: "replace" as const, path: "/data/name", value: name }];

beforeEach(() => vi.mocked(download).mockClear());

async function setup(edited?: string) {
  const user = userEvent.setup();
  const ws = await openWorkspace();
  const id = await importCard(ws, MINIMAL, "minimal.json");
  if (edited !== undefined) await ws.edit(id, rename(edited), "rename");
  await renderWithWorkspace(ws, <OriginalTab id={id} />);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Re-upgrade" }).disabled).toBe(false));
  return { user, ws, id };
}

describe("OriginalTab", () => {
  test("shows the source facts and a 16-hex fingerprint", async () => {
    const { ws, id } = await setup();
    const original = (await ws.original(id))!;
    expect(screen.getByText("minimal.json")).toBeTruthy();
    expect(screen.getByText("v3")).toBeTruthy();
    expect(screen.getByText("json")).toBeTruthy();
    expect(screen.getByText("json-file: read")).toBeTruthy();
    const fingerprint = screen.getByText(`${original.sha256.slice(0, 16)}…`);
    expect(fingerprint.getAttribute("title")).toBe(original.sha256);
    expect(screen.getByText(original.converter)).toBeTruthy();
  });

  test("Download original hands the imported bytes, unchanged, to download()", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("button", { name: "Download original" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes, type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.json");
    expect(Array.from(bytes)).toEqual(Array.from(encode(MINIMAL)));
    expect(type).toBe("application/json");
  });

  test("Reset asks first; Cancel keeps the edit, Reset card restores the lifted card", async () => {
    const { user, ws, id } = await setup("Edited");
    await user.click(screen.getByRole("button", { name: "Reset…" }));
    let dialog = await screen.findByRole("dialog", { name: "Reset this card?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nameOf((await ws.card(id))?.card)).toBe("Edited");
    await user.click(screen.getByRole("button", { name: "Reset…" }));
    dialog = await screen.findByRole("dialog", { name: "Reset this card?" });
    await user.click(within(dialog).getByRole("button", { name: "Reset card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nameOf((await ws.card(id))?.card)).toBe("Minimal");
  });

  test("Re-upgrade lists the edited field and Take this brings back the fresh value", async () => {
    const { user, ws, id } = await setup("Edited");
    await user.click(screen.getByRole("button", { name: "Re-upgrade" }));
    const item = await screen.findByRole("listitem", { name: "/data/name" });
    expect(within(item).getByText('"Edited"')).toBeTruthy();
    expect(within(item).getByText('"Minimal"')).toBeTruthy();
    await user.click(within(item).getByRole("button", { name: "Take this" }));
    expect(await screen.findByText(/No differences/)).toBeTruthy();
    expect(nameOf((await ws.card(id))?.card)).toBe("Minimal");
  });
});
