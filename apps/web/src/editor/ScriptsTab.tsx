import { useId, useRef, useState } from "react";
import { canonicalJson, dictOf, getAt, isObject, languageTag, listed, patternProblem, pointer, splitPattern, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { PatternTester } from "../scripts/PatternTester.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { ChipInput, NumberInput, SelectInput, TextInput } from "./fields.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";
import { carryKeys } from "./scriptKeys.ts";

const SCRIPTS = pointer("data", "scripts");
/** V4 §11.2. */
export const TARGETS: readonly { value: string; label: string }[] = [
  { value: "user_input", label: "User input" },
  { value: "ai_output", label: "Character's replies" },
  { value: "reasoning", label: "Reasoning" },
  { value: "lorebook", label: "Lorebook text" },
  { value: "translation", label: "Translations" },
];
const MODES = [
  { value: "save", label: "Save: change the stored message" },
  { value: "display", label: "Display: change only what is shown" },
  { value: "prompt", label: "Prompt: change only what the model gets" },
];

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);
const strings = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");

/** `find` (V4 §11.1, `/pattern/flags`) split by core splitPattern; a value of another shape is all pattern. */
export function splitFind(find: string): { pattern: string; flags: string; ok: boolean } {
  const parts = splitPattern(find);
  return parts ? { ...parts, ok: true } : { pattern: find, flags: "", ok: false };
}
export const joinFind = (pattern: string, flags: string): string => `/${pattern}/${flags}`;

/** A new script: a pattern to replace, on the character's replies, as shown. */
export const newScript = (): JsonObject => ({ name: "New script", find: "/example/g", replace: "", targets: ["ai_output"], mode: "display" });

const scriptsOf = (card: JsonObject): Json[] => listed(getAt(card, SCRIPTS));

/** Ops on script `index`'s `key` (undefined removes it), or none when the script is no longer there. */
function scriptOps(card: JsonObject, index: number, key: string, value: Json | undefined): PatchOp[] {
  const script = scriptsOf(card)[index];
  if (!isObject(script)) return [];
  const path = pointer("data", "scripts", index, key);
  if (value === undefined) return Object.hasOwn(script, key) ? [{ op: "remove", path }] : [];
  return [{ op: "add", path, value }];
}

/** The ops that make data.scripts `list` (removing it when empty): one op, so a move or a delete is one undo step. */
const listOps = (list: Json[]): PatchOp[] => (list.length ? [{ op: "add", path: SCRIPTS, value: list }] : [{ op: "remove", path: SCRIPTS }]);

function ScriptPane({ id, index, count, script, readOnly }: { id: CardId; index: number; count: number; script: JsonObject; readOnly: boolean }) {
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const [testing, setTesting] = useState(false);
  const testId = useId();
  const p = (...rest: (string | number)[]) => pointer("data", "scripts", index, ...rest);
  const find = splitFind(text(script.find));
  const problem = patternProblem(text(script.find));
  const targets = strings(script.targets);
  const lang = text(script.lang);
  const title = text(script.name) || `Script ${index + 1}`;
  /** A buffered field's commit (inside a flush: no flush here). */
  const set = (key: string, label: string) => (v: Json | undefined) => commit((card) => scriptOps(card, index, key, v), label);
  /** The pattern or the flags: `find` rebuilt from the other half as the fresh card has it. */
  const setFind = (half: "pattern" | "flags") => (v: string) => commit((card) => {
    const now = splitFind(text(dictOf(scriptsOf(card)[index]).find));
    return scriptOps(card, index, "find", half === "pattern" ? joinFind(v, now.flags) : joinFind(now.pattern, v));
  }, half === "pattern" ? "Edit script pattern" : "Edit script flags");
  const move = (to: number) => run(() => commit((card) => {
    const list = [...scriptsOf(card)];
    if (index >= list.length || to < 0 || to >= list.length) return [];
    const [item] = list.splice(index, 1);
    list.splice(to, 0, item!);
    return listOps(list);
  }, "Move script"));
  const remove = () => run(() => commit((card) => {
    const list = scriptsOf(card);
    return index < list.length ? listOps(list.filter((_, i) => i !== index)) : [];
  }, "Delete script"));
  const toggleTarget = (target: string, on: boolean) => run(() => commit((card) => {
    const now = strings(dictOf(scriptsOf(card)[index]).targets);
    const next = TARGETS.map((t) => t.value).filter((t) => (t === target ? on : now.includes(t)));
    // Targets outside the V4 list stay, after the known ones.
    return scriptOps(card, index, "targets", [...next, ...now.filter((t) => !TARGETS.some((k) => k.value === t))]);
  }, "Set script targets"));

  return (
    <section className="script-pane" role="group" aria-label={title} data-path={p()}>
      <div className="field-row">
        <h3>{title}</h3>
        <button type="button" disabled={readOnly || index === 0} onClick={() => void move(index - 1)}>Move up</button>
        <button type="button" disabled={readOnly || index === count - 1} onClick={() => void move(index + 1)}>Move down</button>
        <button type="button" disabled={readOnly} onClick={() => void remove()}>Delete script</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <TextInput label="Name" path={p("name")} value={text(script.name)} readOnly={readOnly}
        onCommit={(v) => set("name", "Edit script name")(v === "" ? undefined : v)} />
      <div data-path={p("find")}>
        <TextInput label="Pattern" path={p("find")} value={find.pattern} readOnly={readOnly} onCommit={setFind("pattern")} />
        <TextInput label="Flags" path={p("find")} value={find.flags} readOnly={readOnly} onCommit={setFind("flags")} />
        {!find.ok && <p className="inline-error">This find isn't written /pattern/flags; saving the pattern rewrites it that way.</p>}
        {find.ok && problem !== undefined && <p className="inline-error" role="alert">The pattern doesn't compile: {problem}</p>}
      </div>
      <TextInput label="Replacement" path={p("replace")} value={text(script.replace)} readOnly={readOnly}
        onCommit={(v) => set("replace", "Edit script replacement")(v)} />
      <div className="field" data-path={p("targets")}>
        <span className="field-label" id={`script-${index}-targets`}>Runs on</span>
        <div className="field-row" role="group" aria-labelledby={`script-${index}-targets`}>
          {TARGETS.map((t) => (
            <label key={t.value}>
              <input type="checkbox" checked={targets.includes(t.value)} disabled={readOnly} onChange={(e) => void toggleTarget(t.value, e.target.checked)} />
              {t.label}
            </label>
          ))}
        </div>
        {targets.length === 0 && <span className="inline-error">A script needs at least one target.</span>}
        {targets.includes("lorebook") && text(script.mode) !== "prompt" && <span className="hint">Lorebook text is changed in prompt mode only.</span>}
      </div>
      <SelectInput label="Mode" path={p("mode")} value={text(script.mode)} readOnly={readOnly}
        options={[...(MODES.some((m) => m.value === script.mode) ? [] : [{ value: text(script.mode), label: script.mode === undefined ? "Choose…" : text(script.mode) }]), ...MODES]}
        onChange={(v) => run(() => commit((card) => scriptOps(card, index, "mode", v), "Set script mode"))} />
      <div className="field-row" data-path={p("enabled")}>
        <label>
          <input type="checkbox" checked={script.enabled !== false} disabled={readOnly}
            onChange={(e) => { const on = e.target.checked; void run(() => commit((card) => scriptOps(card, index, "enabled", on), "Toggle script")); }} />
          Enabled
        </label>
      </div>
      <div className="field-row">
        <span data-path={p("min_depth")}>
          <NumberInput label="From depth" value={num(script.min_depth)} optional min={0} readOnly={readOnly}
            onCommit={(n) => set("min_depth", "Set script min depth")(n)} />
        </span>
        <span data-path={p("max_depth")}>
          <NumberInput label="To depth" value={num(script.max_depth)} optional min={0} readOnly={readOnly}
            onCommit={(n) => set("max_depth", "Set script max depth")(n)} />
        </span>
      </div>
      <ChipInput label="Trim" path={p("trim")} values={strings(script.trim)} readOnly={readOnly}
        onAdd={(v) => commit((card) => scriptOps(card, index, "trim", [...strings(dictOf(scriptsOf(card)[index]).trim), v]), "Add trim")}
        onRemove={(i) => void run(() => commit((card) => {
          const next = strings(dictOf(scriptsOf(card)[index]).trim).filter((_, j) => j !== i);
          return scriptOps(card, index, "trim", next.length ? next : undefined);
        }, "Remove trim"))} />
      <TextInput label="Language (BCP 47)" path={p("lang")} value={lang} readOnly={readOnly}
        onCommit={(v) => set("lang", "Set script language")(v === "" ? undefined : (languageTag(v) ?? v))} />
      {lang !== "" && languageTag(lang) === null && <p className="inline-error">"{lang}" isn't a language tag (such as en or zh-Hant).</p>}
      <div className="script-test">
        {/* A disclosure button (a <summary> has no role to find it by). The tester stays mounted while hidden, so
            its sample text is kept; it changes nothing on the card, so it stays usable in a read-only tab. */}
        <button type="button" aria-expanded={testing} aria-controls={testId} onClick={() => setTesting((t) => !t)}>Test</button>
        <div id={testId} hidden={!testing}>
          <PatternTester label={`Test ${title}`} pattern={find.pattern} flags={find.flags} replacement={text(script.replace)} />
        </div>
      </div>
    </section>
  );
}

/** Spec §5.1 Scripts (V4 §11): each script's pattern, replacement, targets, mode, flags, enabled, depth, trim and
 * language; order by Move up / Move down; a Test panel per script (the pattern tester's Worker, §5.3). */
export function ScriptsTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  const keyed = useRef<{ texts: string[]; keys: string[]; next: number }>({ texts: [], keys: [], next: 0 });
  if (!record) return <p role="status">Loading…</p>;
  const scripts = scriptsOf(record.card);
  // Each pane is keyed by its script, not its position, so its open Test panel and sample text move with it (§3.2.1).
  const texts = scripts.map((s) => canonicalJson(s));
  const k = keyed.current;
  if (texts.length !== k.texts.length || texts.some((t, i) => t !== k.texts[i])) {
    keyed.current = { texts, keys: carryKeys(k.texts, k.keys, texts, () => `script-${++k.next}`), next: k.next };
  }
  const keys = keyed.current.keys;
  const add = () => run(() => commit((card) => listOps([...scriptsOf(card), newScript()]), "Add script"));
  return (
    <div className="scripts-tab" data-path={SCRIPTS}>
      <p className="hint">Find-and-replace rules that travel with the card. They run in this order, each on the result of the one before.</p>
      {error && <p role="alert">{error}</p>}
      {scripts.length === 0 && <p className="empty">No scripts.</p>}
      {scripts.map((s, i) => (isObject(s)
        ? <ScriptPane key={keys[i]} id={id} index={i} count={scripts.length} script={s} readOnly={readOnly} />
        : <p key={keys[i]} className="inline-error" data-path={pointer("data", "scripts", i)}>Script {i + 1} isn't an object; edit it in Raw JSON.</p>))}
      <button type="button" disabled={readOnly} onClick={() => void add()}>Add script</button>
    </div>
  );
}
