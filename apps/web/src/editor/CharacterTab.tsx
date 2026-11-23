import { dictOf, listed, pointer, type Json, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useCard, useEdit, useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { ChipInput, Field, TextInput } from "./fields.tsx";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** §5.2 long text fields, in the order of V4 §5.2 and §5.4. */
const LONG_FIELDS: readonly { key: string; label: string }[] = [
  { key: "description", label: "Description" },
  { key: "personality", label: "Personality" },
  { key: "scenario", label: "Scenario" },
  { key: "mes_example", label: "Example messages" },
  { key: "system_prompt", label: "System prompt" },
  { key: "post_history_instructions", label: "Post-history instructions" },
  { key: "creator_notes", label: "Creator notes" },
];

export function CharacterTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const edit = useEdit(id);
  const { readOnly } = useLock();
  const workspace = useWorkspace();
  const { flush } = useFlushRegistry();
  if (!record) return <p role="status">Loading…</p>;
  // Tag edits first commit pending typing, then build their ops from the card as it now is.
  const tagEdit = async (build: (list: Json[] | undefined) => PatchOp[], label: string) => {
    await flush();
    const fresh = await workspace.card(id);
    if (!fresh) return;
    const t = dictOf(fresh.card.data).tags;
    await edit(build(Array.isArray(t) ? t : undefined), label);
  };
  const data = dictOf(record.card.data);
  const tags = listed(data.tags).filter((t): t is string => typeof t === "string");
  const set = (key: string, label: string) => (v: string) => edit([{ op: "add", path: pointer("data", key), value: v }], `Edit ${label.toLowerCase()}`);

  return (
    <div className="character-tab">
      <TextInput label="Name" path={pointer("data", "name")} value={text(data.name)} onCommit={set("name", "Name")} readOnly={readOnly} />
      <TextInput label="Nickname" path={pointer("data", "nickname")} value={text(data.nickname)} readOnly={readOnly}
        onCommit={(v) => edit([v === "" ? { op: "remove", path: pointer("data", "nickname") } : { op: "add", path: pointer("data", "nickname"), value: v }], "Edit nickname")} />
      {LONG_FIELDS.map((f) => (
        <Field key={f.key} label={f.label} path={pointer("data", f.key)}>
          <BufferedCodeField label={f.label} value={text(data[f.key])} onCommit={set(f.key, f.label)} readOnly={readOnly} />
        </Field>
      ))}
      <ChipInput label="Tags" path={pointer("data", "tags")} values={tags} readOnly={readOnly}
        onAdd={(v) => tagEdit((list) => (list
          ? [{ op: "add", path: pointer("data", "tags", list.length), value: v }]
          : [{ op: "add", path: pointer("data", "tags"), value: [v] }]), "Add tag")}
        onRemove={(i) => tagEdit((list) => (list && i < list.length ? [{ op: "remove", path: pointer("data", "tags", i) }] : []), "Remove tag")} />
      <TextInput label="Creator" path={pointer("data", "creator")} value={text(data.creator)} onCommit={set("creator", "Creator")} readOnly={readOnly} />
      <TextInput label="Character version" path={pointer("data", "character_version")} value={text(data.character_version)}
        onCommit={set("character_version", "Character version")} readOnly={readOnly} />
    </div>
  );
}
