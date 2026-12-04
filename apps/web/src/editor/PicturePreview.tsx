import { useId, useState } from "react";
import { choosePicturePrompt, dictOf, EMOTION_NAMES, PICTURE_FAMILIES, STANDARD_EMOTIONS, type JsonObject } from "@ccedit/core";

const HASH = /^[0-9a-f]{10,64}$/i;
/** Whether engine `engine`'s entry has its own non-empty text `key` (else the choice took it from the top level). */
const engineHas = (card: JsonObject, engine: string | null, key: string): boolean => {
  if (engine === null) return false;
  const v = dictOf(dictOf(dictOf(dictOf(card.data).picture_prompt).engines)[engine])[key];
  return typeof v === "string" && v !== "";
};

/** Where the expression text came from, in core's order: the requested name, then its Appendix B reading, each at the
 * engine's entry and then the top level. */
const expressionFrom = (card: JsonObject, engine: string | null, emotion: string): string => {
  const pp = dictOf(dictOf(card.data).picture_prompt);
  const name = emotion.trim().toLowerCase();
  const has = (level: JsonObject, n: string) => { const v = dictOf(level.emotions); return Object.hasOwn(v, n) && typeof v[n] === "string" && v[n] !== ""; };
  const entry = engine === null ? undefined : dictOf(dictOf(pp.engines)[engine]);
  for (const n of new Set([name, EMOTION_NAMES.get(name) ?? name])) {
    if (entry && has(entry, n)) return `(from engine ${engine})`;
    if (has(pp, n)) return "(from top level)";
  }
  return "(nothing)";
};

/** What an application following V4 §5.6 would draw with, for a model family, a file's hash and an expression.
 * Read-only: it never edits the card. */
export function PicturePreview({ card, engineKeys }: { card: JsonObject; engineKeys: readonly string[] }) {
  const [family, setFamily] = useState("");
  const [sha256, setSha] = useState("");
  const [emotion, setEmotion] = useState("");
  const ids = { families: useId(), emotions: useId() };
  const c = choosePicturePrompt(card, { family, sha256, emotion });
  const positiveFrom = c.source === null ? "(nothing)" : c.source === "engine" ? `(from engine ${c.engine})` : c.source === "top" ? "(from top level)" : "(from appearance)";
  const names = [...new Set([...STANDARD_EMOTIONS, ...Object.keys(dictOf(dictOf(dictOf(card.data).picture_prompt).emotions)),
    ...Object.values(dictOf(dictOf(dictOf(card.data).picture_prompt).engines)).flatMap((e) => Object.keys(dictOf(dictOf(e).emotions)))])];
  const short = sha256.trim() !== "" && !HASH.test(sha256.trim());
  return (
    <details className="picture-preview">
      <summary>Preview</summary>
      <p className="hint">What an application that follows V4 §5.6 draws with: the entry for the file, else the family's (or the one it falls back to), else the top level.</p>
      <label>Model family
        <input type="text" role="combobox" aria-label="Model family" list={ids.families} value={family} onChange={(e) => setFamily(e.target.value)} />
      </label>
      <datalist id={ids.families}>{[...new Set([...PICTURE_FAMILIES.map((f) => f.key), ...engineKeys])].map((k) => <option key={k} value={k} />)}</datalist>
      <label>Model file SHA-256
        <input type="text" aria-label="Model file SHA-256" value={sha256} onChange={(e) => setSha(e.target.value)} />
      </label>
      {short && <span className="hint">A file is matched by 10 to 64 hexadecimal characters of its SHA-256.</span>}
      <label>Expression
        <input type="text" role="combobox" aria-label="Expression" list={ids.emotions} value={emotion} onChange={(e) => setEmotion(e.target.value)} />
      </label>
      <datalist id={ids.emotions}>{names.map((k) => <option key={k} value={k} />)}</datalist>
      <section aria-label="Chosen prompt">
        <dl className="facts">
          <dt>Draw</dt><dd>{c.positive !== null && <code>{c.positive}</code>} <span className="hint">{positiveFrom}</span></dd>
          <dt>Avoid</dt><dd>{c.negative !== null && <code>{c.negative}</code>} <span className="hint">{c.negative === null ? "(nothing)" : engineHas(card, c.engine, "negative") ? `(from engine ${c.engine})` : "(from top level)"}</span></dd>
          {emotion.trim() !== "" && <><dt>Expression text</dt><dd>{c.emotionText !== null ? <><code>{c.emotionText}</code> <span className="hint">{expressionFrom(card, c.engine, emotion)}</span></> : <span className="hint">(nothing)</span>}</dd></>}
          {c.exact && (
            <>
              <dt>Seed</dt><dd>{c.seed !== null ? String(c.seed) : <span className="hint">(none)</span>}</dd>
              <dt>LoRAs</dt><dd>{c.loras.length === 0 ? <span className="hint">(none)</span> : <ul>{c.loras.map((l, i) => <li key={i}>{`${typeof l.name === "string" ? l.name : "unnamed"}${typeof l.weight === "number" ? ` (${l.weight})` : ""}`}</li>)}</ul>}</dd>
              <dt>Settings</dt><dd>{Object.keys(c.settings).length === 0 ? <span className="hint">(none)</span> : <ul>{Object.entries(c.settings).map(([k, v]) => <li key={k}>{`${k}: ${JSON.stringify(v)}`}</li>)}</ul>}</dd>
            </>
          )}
        </dl>
      </section>
    </details>
  );
}
