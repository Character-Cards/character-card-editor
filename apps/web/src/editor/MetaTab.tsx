import { Fragment, useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { dictOf, getAt, isObject, listed, pointer, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useFlushRegistry, useLock } from "../state/WorkspaceContext.tsx";
import { ChipInput, Field, SelectInput, TextInput } from "./fields.tsx";
import { setIn } from "./ops.ts";
import { useFreshEdit } from "./useFreshEdit.ts";

/** V4 §5.4: the content warning identifiers, shown in the editor's words. */
export const CONTENT_WARNINGS: readonly { id: string; label: string }[] = [
  { id: "violence", label: "Violence" },
  { id: "gore", label: "Gore" },
  { id: "sexual_violence", label: "Sexual violence" },
  { id: "non_consent", label: "Non-consent" },
  { id: "self_harm", label: "Self-harm" },
  { id: "suicide", label: "Suicide" },
  { id: "abuse", label: "Abuse" },
  { id: "substance_use", label: "Substance use" },
  { id: "incest", label: "Incest" },
  { id: "horror", label: "Horror" },
  { id: "hateful_language", label: "Hateful language" },
];
const STANDARD = new Set(CONTENT_WARNINGS.map((w) => w.id));

const RATINGS = [
  { value: "", label: "Not stated (unknown)" },
  { value: "general", label: "General" },
  { value: "mature", label: "Mature" },
  { value: "adult", label: "Adult" },
];
const ADULT = [
  { value: "", label: "Not stated" },
  { value: "yes", label: "Yes: every character is an adult" },
  { value: "no", label: "No: at least one is not" },
];
const opts = (none: string, values: readonly string[]) => [{ value: "", label: none }, ...values.map((v) => ({ value: v, label: v.replace(/_/g, " ") }))];
const PERSON = opts("Not stated", ["first", "second", "third"]);
const TENSE = opts("Not stated", ["present", "past"]);
const VOICE: readonly { key: string; label: string; values: readonly string[] }[] = [
  { key: "gender", label: "Voice gender", values: ["female", "male", "neutral"] },
  { key: "age", label: "Voice age", values: ["young_adult", "adult", "middle_aged", "elderly"] },
  { key: "pitch", label: "Pitch", values: ["low", "medium", "high"] },
  { key: "pace", label: "Pace", values: ["slow", "medium", "fast"] },
];
const GENDERS = ["female", "male", "nonbinary"] as const;

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const strings = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");
const orUndefined = (v: string): string | undefined => (v === "" ? undefined : v);
const preview = (v: Json): string => {
  const s = JSON.stringify(v);
  return s.length > 200 ? `${s.slice(0, 200)}…` : s;
};

/** Spec §5.1 Meta & rating: rating, content warnings, characters_adult, license, user_pov, narration, voice,
 * appearance and picture_prompt, and a read-only view of extensions.ccedit with "remove kept original". */
export function MetaTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  const [removing, setRemoving] = useState<string | undefined>();
  const [customError, setCustomError] = useState<string | undefined>();
  const [licenseNote, setLicenseNote] = useState<string | undefined>();
  // A valid https URL typed while the id was empty: held, and committed with the id once that lands.
  const heldUrl = useRef<string | undefined>(undefined);
  const { register } = useFlushRegistry();
  useEffect(() => register(async () => {}, () => { heldUrl.current = undefined; }, () => false), [register]);
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const field = (...segs: string[]) => pointer("data", ...segs);
  /** A buffered field's commit: build from the fresh card, never flush. */
  const setText = (segs: string[], label: string) => (v: string) => commit((card) => setIn(card, ["data", ...segs], orUndefined(v)), label);
  /** A click or a select: commit pending typing first, then build from the fresh card. */
  const act = (segs: string[], value: Json | undefined, label: string) => { setCustomError(undefined); return run(() => commit((card) => setIn(card, ["data", ...segs], value), label)); };

  const warnings = strings(data.content_warnings);
  const custom = warnings.filter((w) => !STANDARD.has(w));
  const toggleWarning = (wid: string, on: boolean) => { setCustomError(undefined); return run(() => commit((card) => {
    const list = strings(getAt(card, field("content_warnings")));
    const next = on ? (list.includes(wid) ? list : [...list, wid]) : list.filter((w) => w !== wid);
    return setIn(card, ["data", "content_warnings"], next.length ? next : undefined);
  }, on ? "Add content warning" : "Remove content warning")); };

  /** A licence field's commit (buffered, so it builds from the fresh card and never flushes). A licence never
   * has no id (V4 §5.4), and a newly typed URL must be https; a refusal commits nothing and says why. */
  const commitLicense = (key: "id" | "url") => (v: string) => commit((card) => {
    const lic = dictOf(getAt(card, field("license")));
    const next: Record<string, Json> = { ...lic, [key]: v };
    if (v === "") delete next[key];
    if (key === "url") heldUrl.current = undefined;
    const held = key === "id" && v !== "" && lic.url === undefined ? heldUrl.current : undefined;
    if (key === "url" && v !== "" && !v.startsWith("https://")) { setLicenseNote("The licence URL must start with https://"); return []; }
    if (Object.keys(next).length > 0 && typeof next.id !== "string") {
      if (key === "url") heldUrl.current = v;
      setLicenseNote("A licence needs an id.");
      return [];
    }
    setLicenseNote(undefined);
    if (held !== undefined) {
      heldUrl.current = undefined;
      return setIn(card, ["data", "license"], { ...next, url: held });
    }
    return setIn(card, ["data", "license", key], orUndefined(v));
  }, key === "id" ? "Edit licence" : "Edit licence URL");

  const license = dictOf(data.license);
  const licenseUrl = text(license.url);
  const pov = dictOf(data.user_pov);
  const genders = strings(pov.genders);
  const narration = dictOf(data.narration);
  const voice = dictOf(data.voice);
  const picture = dictOf(data.picture_prompt);
  const ccedit = dictOf(dictOf(data.extensions).ccedit);
  const kept = dictOf(ccedit.original);
  const source = isObject(ccedit.source) ? ccedit.source : undefined;
  const others = Object.fromEntries(Object.entries(ccedit).filter(([k]) => k !== "original" && k !== "source"));

  const removeKept = async (key: string) => {
    const ok = await run(() => commit((card) => {
      const map = getAt(card, field("extensions", "ccedit", "original"));
      if (!isObject(map) || !Object.hasOwn(map, key)) return [];
      // The last kept original takes its empty map with it.
      return [{ op: "remove", path: Object.keys(map).length === 1 ? field("extensions", "ccedit", "original") : field("extensions", "ccedit", "original", key) }];
    }, "Remove kept original"));
    if (ok) setRemoving(undefined);
  };

  return (
    <div className="meta-tab">
      {error && <p role="alert">{error}</p>}
      <SelectInput label="Rating" path={field("rating")} value={text(data.rating)} options={RATINGS} readOnly={readOnly}
        onChange={(v) => act(["rating"], orUndefined(v), "Set rating")} />
      <div className="field" data-path={field("content_warnings")}>
        <span className="field-label" id="content-warnings-label">Content warnings</span>
        <div className="chips" role="group" aria-labelledby="content-warnings-label">
          {CONTENT_WARNINGS.map((w) => (
            <label key={w.id} className="chip">
              <input type="checkbox" checked={warnings.includes(w.id)} disabled={readOnly} onChange={(e) => void toggleWarning(w.id, e.target.checked)} />
              {w.label}
            </label>
          ))}
        </div>
      </div>
      <ChipInput label="Other content warnings" path={field("content_warnings")} values={custom} readOnly={readOnly}
        onAdd={(v) => {
          // ChipInput adds inside a flush or on Enter: no flush here, only the fresh card.
          if (!/^x_[a-z0-9_]+$/.test(v)) {
            setCustomError(`"${v}" isn't added: a warning of your own starts with x_ and uses only a-z, 0-9 and _ (V4 §5.4).`);
            return;
          }
          setCustomError(undefined);
          return commit((card) => {
            const list = strings(getAt(card, field("content_warnings")));
            return list.includes(v) ? [] : setIn(card, ["data", "content_warnings"], [...list, v]);
          }, "Add content warning");
        }}
        onRemove={(i) => { setCustomError(undefined); void run(() => commit((card) => {
          const list = strings(getAt(card, field("content_warnings")));
          const target = custom[i];
          const next = list.filter((w) => w !== target);
          return setIn(card, ["data", "content_warnings"], next.length ? next : undefined);
        }, "Remove content warning")); }} />
      {customError && <p className="inline-error" role="alert">{customError}</p>}
      <SelectInput label="Characters are adults" path={field("characters_adult")}
        value={data.characters_adult === true ? "yes" : data.characters_adult === false ? "no" : ""} options={ADULT} readOnly={readOnly}
        onChange={(v) => act(["characters_adult"], v === "" ? undefined : v === "yes", "Set characters_adult")} />
      <fieldset data-path={field("license")}>
        <legend>Licence</legend>
        <TextInput label="Licence (SPDX id)" path={field("license", "id")} value={text(license.id)} readOnly={readOnly}
          onCommit={commitLicense("id")} />
        <TextInput label="Licence URL" path={field("license", "url")} value={licenseUrl} readOnly={readOnly}
          onCommit={commitLicense("url")} />
        {(licenseNote ?? (licenseUrl !== "" && !licenseUrl.startsWith("https://") ? "The licence URL must start with https://" : undefined)) &&
          <p className="inline-error">{licenseNote ?? "The licence URL must start with https://"}</p>}
      </fieldset>
      <fieldset data-path={field("user_pov")}>
        <legend>Written for (user point of view)</legend>
        <div className="field-row" data-path={field("user_pov", "genders")}>
          {GENDERS.map((g) => (
            <label key={g}>
              <input type="checkbox" checked={genders.includes(g)} disabled={readOnly}
                onChange={(e) => { const on = e.target.checked; void run(() => commit((card) => {
                  const list = strings(getAt(card, field("user_pov", "genders")));
                  const next = on ? [...new Set([...list, g])] : list.filter((x) => x !== g);
                  return setIn(card, ["data", "user_pov", "genders"], next.length ? GENDERS.filter((x) => next.includes(x)) : undefined);
                }, "Set user genders")); }} />
              {g}
            </label>
          ))}
        </div>
        <TextInput label="User's role" path={field("user_pov", "role")} value={text(pov.role)} readOnly={readOnly}
          onCommit={setText(["user_pov", "role"], "Edit user role")} />
      </fieldset>
      <fieldset data-path={field("narration")}>
        <legend>Narration</legend>
        <SelectInput label="Person" path={field("narration", "person")} value={text(narration.person)} options={PERSON} readOnly={readOnly}
          onChange={(v) => act(["narration", "person"], orUndefined(v), "Set narration person")} />
        <SelectInput label="Tense" path={field("narration", "tense")} value={text(narration.tense)} options={TENSE} readOnly={readOnly}
          onChange={(v) => act(["narration", "tense"], orUndefined(v), "Set narration tense")} />
      </fieldset>
      <fieldset data-path={field("voice")}>
        <legend>Voice</legend>
        {VOICE.map((f) => (
          <SelectInput key={f.key} label={f.label} path={field("voice", f.key)} value={text(voice[f.key])} options={opts("Not stated", f.values)} readOnly={readOnly}
            onChange={(v) => act(["voice", f.key], orUndefined(v), `Set ${f.label.toLowerCase()}`)} />
        ))}
        <TextInput label="Accent" path={field("voice", "accent")} value={text(voice.accent)} readOnly={readOnly}
          onCommit={setText(["voice", "accent"], "Edit accent")} />
        <TextInput label="Voice description" path={field("voice", "description")} value={text(voice.description)} readOnly={readOnly}
          onCommit={setText(["voice", "description"], "Edit voice description")} />
        {isObject(voice.engines) && <p className="hint">Engine settings ({Object.keys(voice.engines).join(", ")}) are edited in Raw JSON.</p>}
      </fieldset>
      <Field label="Appearance" path={field("appearance")}>
        <BufferedCodeField label="Appearance" value={text(data.appearance)} readOnly={readOnly}
          onCommit={setText(["appearance"], "Edit appearance")} />
      </Field>
      <Field label="Picture prompt: draw" path={field("picture_prompt", "positive")}>
        <BufferedCodeField label="Picture prompt: draw" value={text(picture.positive)} readOnly={readOnly}
          onCommit={setText(["picture_prompt", "positive"], "Edit picture prompt")} />
      </Field>
      <Field label="Picture prompt: avoid" path={field("picture_prompt", "negative")}>
        <BufferedCodeField label="Picture prompt: avoid" value={text(picture.negative)} readOnly={readOnly}
          onCommit={setText(["picture_prompt", "negative"], "Edit negative picture prompt")} />
      </Field>
      <section aria-label="Editor data" data-path={field("extensions", "ccedit")} className="ccedit-view">
        <h3>Editor data (extensions.ccedit)</h3>
        {source ? (
          <dl className="facts" aria-label="Provenance">
            {Object.entries(source).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd></Fragment>)}
          </dl>
        ) : <p className="hint">No provenance recorded.</p>}
        {Object.keys(kept).length === 0 ? <p className="hint">No kept originals.</p> : (
          <ul aria-label="Kept originals">
            {Object.entries(kept).map(([key, value]) => (
              <li key={key}>
                <code>{key}</code>: <code>{preview(value)}</code>{" "}
                <button type="button" disabled={readOnly} onClick={() => setRemoving(key)} aria-label={`Remove kept original ${key}`}>Remove…</button>
              </li>
            ))}
          </ul>
        )}
        {Object.keys(others).length > 0 && <pre aria-label="Other editor data">{JSON.stringify(others, null, 2)}</pre>}
      </section>
      <Dialog.Root open={removing !== undefined && !readOnly} onOpenChange={(o) => { if (!o) setRemoving(undefined); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Remove this kept original?</Dialog.Title>
            <Dialog.Description>
              The value the upgrade kept for {removing} is removed from the card. Undo brings it back; the original
              file is not changed.
            </Dialog.Description>
            <div className="dialog-actions">
              <button type="button" onClick={() => { if (removing !== undefined) void removeKept(removing); }}>Remove</button>
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
