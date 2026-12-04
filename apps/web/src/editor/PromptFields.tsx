import { STANDARD_EMOTIONS, type JsonObject } from "@ccedit/core";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { Field } from "./fields.tsx";
import { NamedMap } from "./NamedMap.tsx";
import { shown } from "./pairs.ts";
import type { Writer } from "./writer.ts";

/** Draw (`positive`), Avoid (`negative`) and Expressions (`emotions`) of the object `writer` writes: the top level of
 * picture_prompt, or one engine entry (`prefix` is then its key, and starts each label). */
export function PromptFields({ writer, prefix, value, readOnly }: { writer: Writer; prefix: string; value: JsonObject; readOnly: boolean }) {
  const label = (l: string) => (prefix ? `${prefix} ${l}` : l);
  const text = (key: "positive" | "negative", what: string) => (
    <Field label={label(what)} path={writer.at(key).path}>
      <BufferedCodeField label={label(what)} value={shown(value[key])} readOnly={readOnly}
        onCommit={async (v) => { await writer.at(key).edit(() => (v === "" ? undefined : v), `Edit ${label(what).toLowerCase()} prompt`); }} />
    </Field>
  );
  return (
    <>
      {text("positive", "Draw")}
      {text("negative", "Avoid")}
      <NamedMap noun="expression" label={label("Expressions")} writer={writer.at("emotions")} value={value.emotions}
        suggestions={STANDARD_EMOTIONS} readOnly={readOnly} />
    </>
  );
}
