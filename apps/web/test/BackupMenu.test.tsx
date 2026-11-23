import { beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BackupMenu } from "../src/backup/BackupMenu.tsx";
import { download } from "../src/download.ts";
import { importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

beforeEach(() => vi.mocked(download).mockClear());

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const zipFile = (bytes: Uint8Array) => new File([bytes.slice()], "backup.zip", { type: "application/zip" });

describe("BackupMenu", () => {
  test("Back up workspace downloads the backup zip", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <BackupMenu />);
    await user.click(screen.getByRole("button", { name: "Back up workspace" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, , type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toMatch(/^ccedit-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(type).toBe("application/zip");
  });

  test("restore into an empty workspace adds the cards and reports the count", async () => {
    const user = userEvent.setup();
    const source = await openWorkspace();
    await importCard(source, MINIMAL, "minimal.json");
    const backup = await source.backup();
    const ws = await openWorkspace();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    expect(await screen.findByText("Restored 1 card.")).toBeTruthy();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Minimal"]);
  });

  test("an id clash asks; Keep both adds a second copy", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await importCard(ws, MINIMAL, "minimal.json");
    const backup = await ws.backup();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    const dialog = await screen.findByRole("dialog", { name: "This card is already here" });
    expect(dialog.textContent).toContain("Minimal");
    await user.click(within(dialog).getByRole("button", { name: "Keep both" }));
    expect(await screen.findByText("Restored 1 card.")).toBeTruthy();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Minimal", "Minimal"]);
  });

  test("an id clash answered Replace keeps one copy", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const backup = await ws.backup();
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "Edited" }], "rename");
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    const dialog = await screen.findByRole("dialog", { name: "This card is already here" });
    await user.click(within(dialog).getByRole("button", { name: "Replace" }));
    expect(await screen.findByText("Restored 1 card.")).toBeTruthy();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Minimal"]);
  });

  test("a refused backup shows the reason", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(new Uint8Array([1, 2, 3])));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Restore failed: /);
  });

  test("dismissing the clash dialog reports that card as cancelled", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await importCard(ws, MINIMAL, "minimal.json");
    const backup = await ws.backup();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    await screen.findByRole("dialog", { name: "This card is already here" });
    await user.keyboard("{Escape}");
    expect((await screen.findByRole("list", { name: "Restore failures" })).textContent).toMatch(/cancelled/);
    expect((await ws.summaries()).length).toBe(1);
  });
});
