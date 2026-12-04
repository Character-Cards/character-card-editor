import { dictOf, isObject, type JsonObject } from "@ccedit/core";
import { CheckedInput, nameCheck } from "./CheckedInput.tsx";
import { freshKey, renamed, settingsOf, withSettings, type Pairs } from "./pairs.ts";
import { readAuto, readSetting, showSetting } from "./settings-value.ts";
import type { Writer } from "./writer.ts";

/** Name → typed value rows over an engine entry's settings (its keys not in `reserved`); `writer` writes the entry.
 * A value reads as a number, true/false or text; "text" keeps one such as 5 as the text "5"; an object, list or null
 * is JSON text that must parse. Reserved keys keep their places and are refused as names. */
export function SettingsRows({ label, writer, entry, reserved, readOnly }: {
  label: string; writer: Writer; entry: JsonObject; reserved: ReadonlySet<string>; readOnly: boolean;
}) {
  const settings = settingsOf(entry, reserved);
  const keys = Object.keys(entry);
  const update = (how: "edit" | "act", f: (p: Pairs) => Pairs, what: string) => writer[how]((fresh) => {
    if (!isObject(fresh)) return fresh;
    return withSettings(fresh, reserved, f(settingsOf(dictOf(fresh), reserved)));
  }, what);
  return (
    <fieldset data-path={writer.path} aria-label={label}>
      <legend>{label}</legend>
      {settings.length === 0 ? <p className="empty">No settings.</p> : (
        <ul>
          {settings.map(([name, v], i) => {
            const s = showSetting(v);
            return (
              <li key={i} className="field-row" data-path={writer.at(name).path}>
                <CheckedInput label="Setting" ariaLabel={`${label}: name ${i + 1}`} value={name} trim readOnly={readOnly}
                  check={(t) => (reserved.has(t) ? `${t} has its own field.` : nameCheck("setting", keys.filter((k) => k !== name))(t))}
                  onCommit={(to) => update("edit", (p) => (p.some(([n], j) => n === to && j !== i) ? p : renamed(p, i, to)), "Rename setting")} />
                <CheckedInput label="Value" ariaLabel={`${label}: ${name}`} value={s.text} readOnly={readOnly}
                  check={(t) => { const r = readSetting(t, s.mode); return r.ok ? undefined : r.problem; }}
                  onCommit={(t) => { const r = readSetting(t, s.mode); return r.ok ? update("edit", (p) => p.map(([n, x], j) => [n, j === i ? r.value : x]), "Edit setting") : undefined; }} />
                {s.mode !== "json" && (
                  <label>
                    <input type="checkbox" checked={s.mode === "text"} disabled={readOnly} aria-label={`${label}: ${name} as text`}
                      onChange={(e) => { const on = e.target.checked; void update("act", (p) => p.map(([n, x], j) => [n, j === i ? (on ? (typeof x === "string" ? x : showSetting(x).text) : (typeof x === "string" ? readAuto(x) : x)) : x]), "Edit setting"); }} />
                    text
                  </label>
                )}
                <button type="button" disabled={readOnly} onClick={() => void update("act", (p) => p.filter((_, j) => j !== i), "Remove setting")}>Remove {label}: {name}</button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" disabled={readOnly}
        onClick={() => void update("act", (p) => [...p, [freshKey("setting", [...p.map(([n]) => n), ...reserved]), ""]], "Add setting")}>
        Add setting to {label}
      </button>
    </fieldset>
  );
}
