import { dictOf, isObject, MAX_SEED, PICTURE_ENTRY_FIELDS, PICTURE_FAMILIES, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { EngineFrame } from "./EngineFrame.tsx";
import { Field, NumberInput } from "./fields.tsx";
import { JsonRow } from "./JsonRow.tsx";
import { LoraList } from "./LoraList.tsx";
import { ModelFileFields } from "./ModelFileFields.tsx";
import { freshKey, objectOf, pairsOf, shown } from "./pairs.ts";
import { PicturePreview } from "./PicturePreview.tsx";
import { PromptFields } from "./PromptFields.tsx";
import { SettingsRows } from "./SettingsRows.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";
import { writerFor } from "./writer.ts";

const OTHER = "\u0000other";
const lowercase = (t: string) => (t === t.toLowerCase() ? undefined : "Engine keys are lowercase (V4 §5.6).");

/** V4 §5.6: appearance, and picture_prompt: the top level for any model, and an entry per family of models. */
export function PictureTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const picture = dictOf(data.picture_prompt);
  const appearance = writerFor(commit, run, ["data", "appearance"]);
  const pp = writerFor(commit, run, ["data", "picture_prompt"]);
  const engines = pp.at("engines");
  const pairs = pairsOf(picture.engines);
  const keys = pairs.map(([k]) => k);
  const addEngine = (key: string) => engines.act((fresh) => {
    const p = pairsOf(fresh);
    const k = key === OTHER ? freshKey("custom", p.map(([n]) => n)) : key;
    return p.some(([n]) => n === k) ? fresh : objectOf([...p, [k, {}]]);
  }, "Add engine");
  return (
    <div className="picture-tab">
      {error && <p role="alert">{error}</p>}
      {data.picture_prompt !== undefined && !isObject(data.picture_prompt) && (
        <div className="field" data-path={pp.path}>
          <JsonRow label="Picture prompt (not an object)" ariaLabel="Picture prompt (not an object, JSON)" value={data.picture_prompt} writer={pp} editLabel="Edit picture prompt" readOnly={readOnly} />
        </div>
      )}
      <Field label="Appearance" path={appearance.path} hint="How the character looks, in prose.">
        <BufferedCodeField label="Appearance" value={shown(data.appearance)} readOnly={readOnly}
          onCommit={async (v) => { await appearance.edit(() => (v === "" ? undefined : v), "Edit appearance"); }} />
      </Field>
      <fieldset data-path={pp.path} aria-label="For any model">
        <legend>For any model</legend>
        <p className="hint">Plain words and comma-separated tags, with no weights, quality tags or trigger words, so that any picture model can use them.</p>
        <PromptFields writer={pp} prefix="" value={picture} readOnly={readOnly} />
      </fieldset>
      <section aria-label="Picture engines" data-path={engines.path}>
        <h3>For one family of models</h3>
        <p className="hint">Prompts in the family's own syntax, and the model file, LoRAs, seed and settings the pictures were made with.</p>
        {picture.engines !== undefined && !isObject(picture.engines) && (
          <JsonRow label="Picture engines (not an object)" ariaLabel="Picture engines (not an object, JSON)" value={picture.engines} writer={engines} editLabel="Edit picture engines" readOnly={readOnly} />
        )}
        {pairs.map(([key, value], i) => (
          <EngineFrame key={i} engines={engines} index={i} name={key} others={keys.filter((_, j) => j !== i)} value={value} readOnly={readOnly} keyCheck={lowercase}>
            {(entry, w) => (
              <>
                <PromptFields writer={w} prefix={key} value={entry} readOnly={readOnly} />
                <fieldset data-path={w.at("model").path} aria-label={`${key} model file`}>
                  <legend>{key} model file</legend>
                  {entry.model !== undefined && !isObject(entry.model) && <p className="hint">Not a model file: {JSON.stringify(entry.model)}. Typing below replaces it.</p>}
                  <ModelFileFields prefix={`${key} model`} writer={w.at("model")} value={dictOf(entry.model)} readOnly={readOnly} />
                </fieldset>
                <LoraList name={key} writer={w.at("loras")} value={entry.loras} readOnly={readOnly} />
                <div className="field" data-path={w.at("seed").path}>
                  <NumberInput label={`${key} seed`} value={typeof entry.seed === "number" ? entry.seed : undefined} optional integer min={0} max={MAX_SEED}
                    readOnly={readOnly} onCommit={async (n) => { await w.at("seed").edit(() => n as Json | undefined, `Set ${key} seed`); }} />
                  {entry.seed !== undefined && typeof entry.seed !== "number" && <span className="hint">Not a number: {JSON.stringify(entry.seed)}</span>}
                </div>
                <SettingsRows label={`${key} settings`} writer={w} entry={entry} reserved={PICTURE_ENTRY_FIELDS} readOnly={readOnly} />
              </>
            )}
          </EngineFrame>
        ))}
        <select aria-label="Add engine" value="" disabled={readOnly} onChange={(e) => { if (e.target.value) void addEngine(e.target.value); }}>
          <option value="">Add engine…</option>
          {PICTURE_FAMILIES.map((f) => (
            <option key={f.key} value={f.key} disabled={keys.includes(f.key)}>
              {f.key}: {f.models}{f.fallback ? ` (else ${f.fallback})` : ""}
            </option>
          ))}
          <option value={OTHER}>Another name…</option>
        </select>
      </section>
      <PicturePreview card={record.card} engineKeys={keys} />
    </div>
  );
}
