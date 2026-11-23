import { useState } from "react";
import { dictOf, entryBaseHash, getAt, languageTag, listed, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../../code/BufferedCodeField.tsx";
import { useRun } from "../../panels/useRun.ts";
import { ChipInput, Field, TextInput } from "../fields.tsx";
import { setDeep } from "../ops.ts";
import { useFreshEdit } from "../useFreshEdit.ts";
import { StaleMarker } from "../locales/LocalesTab.tsx";
import { checkNewTag, entryState, localeTags } from "../locales/translations.ts";
import { bookSegments, entryPointer } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const strings = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");

/** V4 §8.6: an entry's translations (content, keys, additional keys, name, comment) by language tag, each with a stale
 * marker from its `base_hash`; add, remove, and "Mark as up to date" (one undoable edit). */
export function EntryTranslations({ id, kind, index, entry, readOnly }: { id: CardId; kind: "card" | "lorebook"; index: number; entry: JsonObject; readOnly: boolean }) {
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const segs = (tag: string, ...rest: (string | number)[]) => [...bookSegments(kind), "entries", index, "localizations", tag, ...rest];
  // The translation (…entries, index, localizations, tag) stays when its last field is emptied.
  const keep = bookSegments(kind).length + 4;
  const tags = localeTags(entry);
  const freshEntry = (card: JsonObject): JsonObject => dictOf(getAt(card, entryPointer(kind, index)));
  const set = (tag: string, key: string, label: string) => (v: Json | undefined) =>
    commit((card) => setDeep(card, segs(tag, key), v === "" ? undefined : v, keep), `Edit ${tag} entry ${label}`);
  const listOps = (tag: string, key: string, change: (now: string[]) => string[]) => (card: JsonObject): PatchOp[] => {
    const next = change(strings(getAt(card, entryPointer(kind, index, "localizations", tag, key))));
    return setDeep(card, segs(tag, key), next.length ? next : undefined, keep);
  };
  const add = () => {
    const checked = checkNewTag(typed, tags, undefined, languageTag);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return;
    }
    setProblem(undefined);
    void run(async () => {
      await commit((card) => (localeTags(freshEntry(card)).some((t) => t.toLowerCase() === checked.tag.toLowerCase())
        ? [] : setDeep(card, segs(checked.tag), {}, keep)), `Add entry translation ${checked.tag}`);
      setTyped("");
    });
  };
  const remove = (tag: string) => run(() => commit((card) => {
    const all = dictOf(freshEntry(card).localizations);
    if (!Object.hasOwn(all, tag)) return [];
    return [{ op: "remove", path: Object.keys(all).length === 1 ? entryPointer(kind, index, "localizations") : entryPointer(kind, index, "localizations", tag) }];
  }, `Remove entry translation ${tag}`));

  return (
    <section className="entry-translations" aria-label="Translations" data-path={entryPointer(kind, index, "localizations")}>
      <h4>Translations</h4>
      {error && <p role="alert">{error}</p>}
      {tags.map((tag) => {
        const loc = dictOf(dictOf(entry.localizations)[tag]);
        const content = text(loc.content);
        const path = (...rest: string[]) => entryPointer(kind, index, "localizations", tag, ...rest);
        return (
          <div key={tag} className="entry-locale" role="group" aria-label={`Translation ${tag}`} data-path={path()}>
            <div className="field-row">
              <strong>{tag}</strong>
              <StaleMarker state={entryState(entry, loc)} canMark readOnly={readOnly} label={`the ${tag} translation`}
                onMark={() => run(() => commit((card) => {
                  const now = freshEntry(card);
                  return Object.hasOwn(dictOf(now.localizations), tag) ? setDeep(card, segs(tag, "base_hash"), entryBaseHash(now), keep) : [];
                }, `Mark ${tag} entry translation as up to date`))} />
              <button type="button" disabled={readOnly} onClick={() => void remove(tag)}>Remove translation {tag}</button>
            </div>
            <TextInput label={`${tag} name`} path={path("name")} value={text(loc.name)} readOnly={readOnly} onCommit={set(tag, "name", "name")} />
            <TextInput label={`${tag} comment`} path={path("comment")} value={text(loc.comment)} readOnly={readOnly} onCommit={set(tag, "comment", "comment")} />
            <ChipInput label={`${tag} keys`} path={path("keys")} values={strings(loc.keys)} readOnly={readOnly}
              onAdd={(k) => commit(listOps(tag, "keys", (now) => [...now, k]), "Add translated key")}
              onRemove={(i) => void run(() => commit(listOps(tag, "keys", (now) => now.filter((_, j) => j !== i)), "Remove translated key"))} />
            <ChipInput label={`${tag} additional keys`} path={path("additional_keys")} values={strings(loc.additional_keys)} readOnly={readOnly}
              onAdd={(k) => commit(listOps(tag, "additional_keys", (now) => [...now, k]), "Add translated additional key")}
              onRemove={(i) => void run(() => commit(listOps(tag, "additional_keys", (now) => now.filter((_, j) => j !== i)), "Remove translated additional key"))} />
            <Field label={`${tag} content`} path={path("content")}
              hint={content.startsWith("@@") ? <span className="inline-error">A translated content must not begin with decorators (V4 §8.6): they are written in the entry's own content only.</span> : undefined}>
              <BufferedCodeField label={`${tag} content`} value={content} readOnly={readOnly} onCommit={set(tag, "content", "content")} />
            </Field>
          </div>
        );
      })}
      <div className="field-row">
        <label>
          New translation
          <input type="text" value={typed} readOnly={readOnly} aria-invalid={problem ? true : undefined} placeholder="fr, pt-BR…"
            onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        </label>
        <button type="button" disabled={readOnly || typed.trim() === ""} onClick={add}>Add translation</button>
        {problem && <span className="inline-error" role="alert">{problem}</span>}
      </div>
    </section>
  );
}
