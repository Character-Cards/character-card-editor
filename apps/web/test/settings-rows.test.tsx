import { expect, test } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { dictOf, getAt, type Json } from "@ccedit/core";
import { SettingsRows } from "../src/editor/SettingsRows.tsx";
import { useFreshEdit } from "../src/editor/useFreshEdit.ts";
import { writerFor } from "../src/editor/writer.ts";
import { useRun } from "../src/panels/useRun.ts";
import { useCard } from "../src/state/WorkspaceContext.tsx";
import type { CardId } from "@ccedit/workspace";
import { importCard, openWorkspace, renderWithWorkspace, v4Card } from "./helpers.tsx";

function Harness({ id }: { id: CardId }) {
  const record = useCard(id);
  const commit = useFreshEdit(id);
  const { run } = useRun();
  if (!record) return null;
  const writer = writerFor(commit, run, ["data", "extensions", "x"]);
  return <SettingsRows label="Settings" writer={writer} entry={dictOf(getAt(record.card, "/data/extensions/x"))} reserved={new Set(["positive"])} readOnly={false} />;
}

test("the text toggle keeps a value typed but not yet blurred", async () => {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card({ extensions: { x: { positive: "p", steps: 6 } } }), "vee.json");
  await renderWithWorkspace(workspace, <Harness id={id} />);
  const user = userEvent.setup();
  const value = await screen.findByLabelText("Settings: steps");
  await user.clear(value);
  await user.type(value, "7");
  await user.click(screen.getByLabelText("Settings: steps as text"));
  const stored = async (): Promise<Json | undefined> => getAt((await workspace.card(id))!.card, "/data/extensions/x/steps");
  await waitFor(async () => expect(await stored()).toBe("7"));
});
