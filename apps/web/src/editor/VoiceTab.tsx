import { dictOf, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { EngineFrame } from "./EngineFrame.tsx";
import { SelectInput, TextInput } from "./fields.tsx";
import { freshKey, objectOf, pairsOf } from "./pairs.ts";
import { SettingsRows } from "./SettingsRows.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";
import { writerFor } from "./writer.ts";

const VOICE: readonly { key: string; label: string; values: readonly string[] }[] = [
  { key: "gender", label: "Voice gender", values: ["female", "male", "neutral"] },
  { key: "age", label: "Voice age", values: ["young_adult", "adult", "middle_aged", "elderly"] },
  { key: "pitch", label: "Pitch", values: ["low", "medium", "high"] },
  { key: "pace", label: "Pace", values: ["slow", "medium", "fast"] },
];
const NONE: ReadonlySet<string> = new Set();
const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const orUndefined = (v: string): string | undefined => (v === "" ? undefined : v);
const opts = (values: readonly string[]) => [{ value: "", label: "Not stated" }, ...values.map((v) => ({ value: v, label: v.replace(/_/g, " ") }))];

/** V4 §5.6 voice: the voice in words any speech engine can approximate, and each engine's own choices. */
export function VoiceTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const voice = dictOf(dictOf(record.card.data).voice);
  const w = writerFor(commit, run, ["data", "voice"]);
  const engines = w.at("engines");
  const pairs = pairsOf(voice.engines);
  const keys = pairs.map(([k]) => k);
  return (
    <div className="voice-tab" data-path={w.path}>
      {error && <p role="alert">{error}</p>}
      {VOICE.map((f) => (
        <SelectInput key={f.key} label={f.label} path={w.at(f.key).path} value={text(voice[f.key])} options={opts(f.values)} readOnly={readOnly}
          onChange={(v) => w.at(f.key).act(() => orUndefined(v), `Set ${f.label.toLowerCase()}`)} />
      ))}
      <TextInput label="Accent" path={w.at("accent").path} value={text(voice.accent)} readOnly={readOnly}
        onCommit={async (v) => { await w.at("accent").edit(() => orUndefined(v), "Edit accent"); }} />
      <TextInput label="Voice description" path={w.at("description").path} value={text(voice.description)} readOnly={readOnly}
        onCommit={async (v) => { await w.at("description").edit(() => orUndefined(v), "Edit voice description"); }} />
      <section aria-label="Speech engines" data-path={engines.path}>
        <h3>Speech engines</h3>
        <p className="hint">Each engine's own choices, keyed by its name: a voice identifier, and numbers for pitch or speed. Pitch and pace above describe the voice in words; don't fill them in from one engine's numbers (V4 §5.6).</p>
        {pairs.map(([key, value], i) => (
          <EngineFrame key={i} engines={engines} index={i} name={key} others={keys.filter((_, j) => j !== i)} value={value} readOnly={readOnly}>
            {(entry, ew) => <SettingsRows label={`${key} settings`} writer={ew} entry={entry} reserved={NONE} readOnly={readOnly} />}
          </EngineFrame>
        ))}
        <button type="button" disabled={readOnly}
          onClick={() => void engines.act((fresh) => { const p = pairsOf(fresh); return objectOf([...p, [freshKey("engine", p.map(([k]) => k)), {}]]); }, "Add engine")}>
          Add engine
        </button>
      </section>
    </div>
  );
}
