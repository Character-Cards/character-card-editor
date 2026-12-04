import type { JsonObject } from "@ccedit/core";
import { CheckedInput } from "./CheckedInput.tsx";
import { TextInput } from "./fields.tsx";
import { shown } from "./pairs.ts";
import type { Writer } from "./writer.ts";

const SHA = /^[0-9a-fA-F]{64}$/;

/** A model file's name, sha256 (64 hex characters, stored lower-cased) and https url (V4 §5.6 ModelFile). */
export function ModelFileFields({ prefix, writer, value, readOnly }: { prefix: string; writer: Writer; value: JsonObject; readOnly: boolean }) {
  const set = (key: string) => async (v: string) => {
    await writer.at(key).edit(() => (v === "" ? undefined : key === "sha256" ? v.toLowerCase() : v), `Edit ${prefix} ${key}`);
  };
  return (
    <>
      <TextInput label={`${prefix} name`} path={writer.at("name").path} value={shown(value.name)} readOnly={readOnly} onCommit={set("name")} />
      <div className="field" data-path={writer.at("sha256").path}>
        <CheckedInput label={`${prefix} sha256`} value={shown(value.sha256)} trim readOnly={readOnly}
          check={(t) => (t === "" || SHA.test(t) ? undefined : "The SHA-256 of the whole file: 64 hexadecimal characters.")} onCommit={set("sha256")} />
      </div>
      <div className="field" data-path={writer.at("url").path}>
        <CheckedInput label={`${prefix} URL`} value={shown(value.url)} trim readOnly={readOnly}
          check={(t) => (t === "" || t.startsWith("https://") ? undefined : "The URL must start with https://")} onCommit={set("url")} />
      </div>
    </>
  );
}
