import { useState } from "react";
import { baseField, dictOf, languageTag, listed, pointer, type Json, type JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../../code/BufferedCodeField.tsx";
import { useRun } from "../../panels/useRun.ts";
import { useCard, useLock } from "../../state/WorkspaceContext.tsx";
import { Field, SelectInput, TextInput } from "../fields.tsx";
import { setDeep } from "../ops.ts";
import { useFreshEdit } from "../useFreshEdit.ts";
import {
  CARD_FIELDS, GREETING_LISTS, LOCALE_KEEP, checkNewTag, fieldState, greetingOps, greetingState, localePointer, localeSegs, localeTags,
  markCardOps, otherFingerprints, removeFingerprintOps, type TranslationState,
} from "./translations.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const ORIGINS = [
  { value: "", label: "Not stated" },
  { value: "author", label: "The card's author" },
  { value: "machine", label: "A machine" },
  { value: "community", label: "Someone else" },
];
const STATE_TEXT: Record<Exclude<TranslationState, "none">, string> = {
  untracked: "No fingerprint: state unknown",
  current: "Up to date",
  stale: "Out of date: the base text changed",
};

/** A stale marker and, where it helps, "Mark as up to date". */
export function StaleMarker({ state, canMark, onMark, readOnly, label }: {
  state: TranslationState; canMark: boolean; onMark: () => unknown; readOnly: boolean; label: string;
}) {
  if (state === "none") return null;
  return (
    <span className={`stale-marker stale-${state}`}>
      <span className={state === "stale" ? "badge badge-pending" : "hint"}>{STATE_TEXT[state]}</span>
      {state !== "current" && (
        <button type="button" disabled={readOnly || !canMark} aria-label={`Mark ${label} as up to date`}
          title={canMark ? undefined : "Say who made this translation first."} onClick={() => void onMark()}>
          Mark as up to date
        </button>
      )}
    </span>
  );
}

function LocalePane({ id, tag, data, loc, readOnly }: { id: CardId; tag: string; data: JsonObject; loc: JsonObject; readOnly: boolean }) {
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const meta = dictOf(loc.meta);
  const hasOrigin = typeof meta.origin === "string" && meta.origin !== "";
  const setField = (key: string, label: string) => (v: string) =>
    commit((card) => setDeep(card, localeSegs(tag, ...key.split(".")), v === "" ? undefined : v, LOCALE_KEEP), `Edit ${tag} ${label.toLowerCase()}`);
  const mark = (key: string, label: string, index?: number) => run(() => commit((card) => {
    const ops = markCardOps(card, tag, key, index);
    if (!ops.length && !dictOf(dictOf(dictOf(dictOf(card.data).localizations)[tag]).meta).origin) throw new Error("Say who made this translation first.");
    return ops;
  }, `Mark ${tag} ${label.toLowerCase()} as up to date`));
  const remove = () => run(() => commit((card) => {
    const all = dictOf(dictOf(card.data).localizations);
    if (!Object.hasOwn(all, tag)) return [];
    return [{ op: "remove", path: Object.keys(all).length === 1 ? pointer("data", "localizations") : localePointer(tag) }];
  }, `Remove locale ${tag}`));

  return (
    <section className="locale-pane" role="group" aria-label={`Locale ${tag}`} data-path={localePointer(tag)}>
      <div className="field-row">
        <h3>{tag}</h3>
        <button type="button" disabled={readOnly} onClick={() => void remove()}>Remove locale {tag}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="field-row" data-path={localePointer(tag, "meta")}>
        <SelectInput label="Made by" path={localePointer(tag, "meta", "origin")} value={text(meta.origin)} options={ORIGINS} readOnly={readOnly}
          onChange={(v) => run(() => commit((card) => {
            // origin is required while meta exists: "Not stated" removes meta only when nothing else is in it.
            if (v !== "") return setDeep(card, localeSegs(tag, "meta", "origin"), v, LOCALE_KEEP);
            const now = dictOf(dictOf(dictOf(dictOf(card.data).localizations)[tag]).meta);
            return Object.keys(now).every((k) => k === "origin") ? setDeep(card, localeSegs(tag, "meta"), undefined, LOCALE_KEEP) : [];
          }, `Set ${tag} origin`))} />
        <TextInput label="Translator" path={localePointer(tag, "meta", "translator")} value={text(meta.translator)} readOnly={readOnly || !hasOrigin}
          onCommit={(v) => commit((card) => setDeep(card, localeSegs(tag, "meta", "translator"), v === "" ? undefined : v, LOCALE_KEEP), `Edit ${tag} translator`)} />
      </div>
      {!hasOrigin && <p className="hint">Say who made this translation to record fingerprints ("Mark as up to date") and a translator.</p>}
      {CARD_FIELDS.map((f) => {
        const path = localePointer(tag, ...f.key.split("."));
        const label = `${tag} ${f.label}`;
        const base = text(baseField(data, f.key));
        const value = text(baseField(loc, f.key));
        return (
          <Field key={f.key} label={f.label} path={path}
            hint={<StaleMarker state={fieldState(data, loc, f.key)} canMark={hasOrigin} readOnly={readOnly} label={label} onMark={() => mark(f.key, f.label)} />}>
            {base !== "" && <details className="base-text"><summary>Base text</summary><pre>{base}</pre></details>}
            {f.long
              ? <BufferedCodeField label={label} value={value} readOnly={readOnly} onCommit={setField(f.key, f.label)} />
              : <TextInput label={label} path={path} value={value} readOnly={readOnly} onCommit={setField(f.key, f.label)} />}
          </Field>
        );
      })}
      {otherFingerprints(data, tag, loc).length > 0 && <h4>Other fingerprints</h4>}
      {otherFingerprints(data, tag, loc).map((o) => (
        <div key={`${o.key}-${o.index ?? ""}`} className="field-row other-fingerprint" data-path={o.path}>
          <code>{o.index === undefined ? o.key : `${o.key}[${o.index}]`}</code>
          <span className="hint">No field to compare</span>
          <button type="button" disabled={readOnly} aria-label={`Remove fingerprint ${tag} ${o.index === undefined ? o.key : `${o.key}[${o.index}]`}`}
            onClick={() => void run(() => commit((card) => removeFingerprintOps(card, tag, o.key, o.index), `Remove ${tag} fingerprint ${o.key}`))}>
            Remove fingerprint
          </button>
        </div>
      ))}
      {GREETING_LISTS.map((g) => listed(data[g.key]).map((baseGreeting, i) => {
        const label = `${tag} ${g.label} ${i + 1}`;
        return (
          <Field key={`${g.key}-${i}`} label={`${g.label} ${i + 1}`} path={localePointer(tag, g.key, i)}
            hint={<StaleMarker state={greetingState(data, loc, g.key, i)} canMark={hasOrigin} readOnly={readOnly} label={label} onMark={() => mark(g.key, `${g.label} ${i + 1}`, i)} />}>
            <details className="base-text"><summary>Base text</summary><pre>{text(baseGreeting)}</pre></details>
            <BufferedCodeField label={label} value={text(listed(loc[g.key])[i])} readOnly={readOnly}
              onCommit={(v) => commit((card) => greetingOps(card, tag, g.key, i, v), `Edit ${label.toLowerCase()}`)} />
          </Field>
        );
      }))}
    </section>
  );
}

/** Spec §5.1 Locales (V4 §6): the base language, and each locale's translations with stale markers; add and remove
 * locales (tags checked with core languageTag). */
export function LocalesTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const [langProblem, setLangProblem] = useState<string | undefined>();
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const tags = localeTags(data);
  const language = text(data.language);
  const add = () => {
    const checked = checkNewTag(typed, tags, language || undefined, languageTag);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return;
    }
    setProblem(undefined);
    void run(async () => {
      await commit((card) => {
        const fresh = dictOf(card.data);
        if ("problem" in checkNewTag(checked.tag, localeTags(fresh), text(fresh.language) || undefined, languageTag)) return [];
        return setDeep(card, localeSegs(checked.tag), {}, LOCALE_KEEP);
      }, `Add locale ${checked.tag}`);
      setTyped("");
    });
  };
  return (
    <div className="locales-tab" data-path={pointer("data", "localizations")}>
      {error && <p role="alert">{error}</p>}
      <TextInput label="Base language (BCP 47)" path={pointer("data", "language")} value={language} readOnly={readOnly}
        onCommit={(v) => commit((card) => {
          const next = v.trim() === "" ? undefined : (languageTag(v) ?? v.trim());
          if (next !== undefined && localeTags(dictOf(card.data)).some((t) => t.toLowerCase() === next.toLowerCase())) {
            setLangProblem(`There is already a ${next} locale.`);
            return [];
          }
          setLangProblem(undefined);
          return setDeep(card, ["data", "language"], next, 1);
        }, "Set base language")} />
      {langProblem && <p className="inline-error" role="alert" data-testid="language-problem">{langProblem}</p>}
      {language !== "" && languageTag(language) === null && <p className="inline-error">"{language}" isn't a language tag.</p>}
      {tags.length === 0 && <p className="empty">No translations.</p>}
      {tags.map((tag) => <LocalePane key={tag} id={id} tag={tag} data={data} loc={dictOf(dictOf(data.localizations)[tag])} readOnly={readOnly} />)}
      <div className="field-row">
        <label>
          New locale
          <input type="text" value={typed} readOnly={readOnly} aria-invalid={problem ? true : undefined} placeholder="fr, pt-BR, zh-Hant…"
            onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        </label>
        <button type="button" disabled={readOnly || typed.trim() === ""} onClick={add}>Add locale</button>
        {problem && <span className="inline-error" role="alert">{problem}</span>}
      </div>
    </div>
  );
}
