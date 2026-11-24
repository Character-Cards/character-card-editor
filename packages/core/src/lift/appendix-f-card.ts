import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import { pointer, setOrRemove, type PatchOp } from "../patch.ts";
import { keepOriginal, markDerived, type Recorder } from "../recorder.ts";

/** F.2: RisuAI's licence names as V4 licence objects; undefined for an empty value, null for an unknown one. */
export function risuLicense(value: Json | undefined): JsonObject | null | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (v === "") return undefined;
  if (v.toLowerCase() === "private") return { id: "CC-BY-NC-ND-4.0" };
  if (/^CC BY(?:-NC)?(?:-SA|-ND)? 4\.0$/.test(v)) return { id: v.replace(/ /g, "-") };
  return null;
}

/** F.2: `name=value` lines; the value runs to the next `=`; empty names or values skipped; the first line wins. */
export function parseDefaultVariables(text: string): JsonObject {
  const out: JsonObject = {};
  for (const line of text.split("\n")) {
    const [name = "", value = ""] = line.replace(/\r$/, "").split("=");
    if (name === "" || value === "" || Object.hasOwn(out, name)) continue;
    Object.defineProperty(out, name, { value, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

type Converted = { scripts: JsonObject[] } | { reason: string };

const ST_TARGETS: Record<number, string> = { 1: "user_input", 2: "ai_output", 5: "lorebook", 6: "reasoning" };
const ST_KEYS = new Set(["scriptName", "id", "findRegex", "replaceString", "placement", "disabled", "markdownOnly", "promptOnly",
  "runOnEdit", "substituteRegex", "minDepth", "maxDepth", "trimStrings"]);
const absent = (v: Json | undefined): boolean => v === undefined || v === null;

/** F.3, SillyTavern: one regex_scripts item as V4 scripts, or why it can't be. A script with a key or a value
 * this reading doesn't cover stays where it is, so nothing is dropped. */
export function stScript(script: Json): Converted {
  if (!isObject(script)) return { reason: "it isn't an object" };
  const findRegex = script.findRegex;
  if (typeof findRegex !== "string" || findRegex === "") return { reason: "it has no pattern" };
  if (script.runOnEdit === true) return { reason: "runOnEdit has no V4 equivalent" };
  const sub = script.substituteRegex;
  if (!absent(sub) && sub !== false && sub !== 0) return { reason: "substituteRegex has no V4 equivalent" };
  const extra = Object.keys(script).find((k) => !ST_KEYS.has(k));
  if (extra !== undefined) return { reason: `its key ${extra} has no V4 equivalent` };
  for (const k of ["disabled", "markdownOnly", "promptOnly", "runOnEdit"]) {
    if (!absent(script[k]) && typeof script[k] !== "boolean") return { reason: `${k} isn't true or false` };
  }
  for (const k of ["scriptName", "id"]) {
    if (!absent(script[k]) && typeof script[k] !== "string") return { reason: `${k} isn't text` };
  }
  if (!absent(script.replaceString) && typeof script.replaceString !== "string") return { reason: "replaceString isn't text" };
  for (const k of ["minDepth", "maxDepth"]) {
    const d = script[k];
    if (!absent(d) && !(typeof d === "number" && Number.isInteger(d) && d >= 0)) return { reason: `${k} isn't a whole number from 0` };
  }
  const trimSrc = script.trimStrings;
  if (!absent(trimSrc) && !(Array.isArray(trimSrc) && trimSrc.every((t) => typeof t === "string"))) return { reason: "trimStrings isn't a list of text" };
  const placement = script.placement;
  if (!Array.isArray(placement) || !placement.length) return { reason: "it has no placement" };
  const targets: string[] = [];
  for (const p of placement) {
    const t = typeof p === "number" ? ST_TARGETS[p] : undefined;
    if (!t) return { reason: `placement ${JSON.stringify(p)} has no V4 target` };
    if (!targets.includes(t)) targets.push(t);
  }
  const find = /^\/[\s\S]+\/[dgimsuvy]*$/.test(findRegex) ? findRegex : `/${findRegex}/`;
  const raw = typeof script.replaceString === "string" ? script.replaceString : "";
  const replace = raw.replace(/\{\{match\}\}|\$0|\$[&$`']/gi, (m) => (m.toLowerCase() === "{{match}}" || m === "$0" ? "$&" : `$${m}`));
  const base: JsonObject = {};
  if (typeof script.scriptName === "string") base.name = script.scriptName;
  if (typeof script.id === "string") base.id = script.id;
  Object.assign(base, { find, replace, targets });
  if (script.disabled === true) base.enabled = false;
  if (typeof script.minDepth === "number") base.min_depth = script.minDepth;
  if (typeof script.maxDepth === "number") base.max_depth = script.maxDepth;
  const trim = listed(trimSrc).filter((t): t is string => typeof t === "string" && t !== "");
  if (trim.length) base.trim = trim;
  const modes = script.markdownOnly === true && script.promptOnly === true ? ["display", "prompt"]
    : script.markdownOnly === true ? ["display"]
    : script.promptOnly === true ? ["prompt"]
    : ["save"];
  return { scripts: modes.map((mode) => ({ ...clone(base), mode })) };
}

const RISU_TYPES: Record<string, { targets: string[]; mode: string }> = {
  editinput: { targets: ["user_input"], mode: "save" },
  editoutput: { targets: ["ai_output"], mode: "save" },
  editprocess: { targets: ["user_input", "ai_output"], mode: "prompt" },
  editdisplay: { targets: ["user_input", "ai_output"], mode: "display" },
  edittrans: { targets: ["translation"], mode: "display" },
};
const RISU_COMMAND = /^@@(emo|inject|move_top|move_bottom|repeat_back)\b/;
const RISU_KEYS = new Set(["comment", "in", "out", "type", "ableFlag", "flag"]);

/** Whether a RisuAI script's flag holds something the converted script doesn't represent: the whole flag when
 * ableFlag isn't true (RisuAI ignores it, V4 has no place for it), else its `<…>` commands. */
export function risuFlagDropped(script: Json): boolean {
  if (!isObject(script) || typeof script.flag !== "string" || script.flag.trim() === "") return false;
  return script.ableFlag === true ? /<[^>]*>/.test(script.flag) : true;
}

/** F.3, RisuAI: one customScripts item as V4 scripts, or why it can't be. */
export function risuScript(script: Json): Converted {
  if (!isObject(script)) return { reason: "it isn't an object" };
  if (script.type === "disabled") return { reason: "a disabled RisuAI script records no targets" };
  const kind = typeof script.type === "string" ? RISU_TYPES[script.type] : undefined;
  if (!kind) return { reason: `type ${JSON.stringify(script.type)} has no V4 equivalent` };
  if (typeof script.in !== "string" || script.in === "") return { reason: "it has no pattern" };
  if (!absent(script.out) && typeof script.out !== "string") return { reason: "out isn't text" };
  if (!absent(script.comment) && typeof script.comment !== "string") return { reason: "comment isn't text" };
  if (!absent(script.flag) && typeof script.flag !== "string") return { reason: "flag isn't text" };
  if (!absent(script.ableFlag) && typeof script.ableFlag !== "boolean") return { reason: "ableFlag isn't true or false" };
  const extra = Object.keys(script).find((k) => !RISU_KEYS.has(k));
  if (extra !== undefined) return { reason: `its key ${extra} has no V4 equivalent` };
  const out = typeof script.out === "string" ? script.out : "";
  const command = RISU_COMMAND.exec(out);
  if (command) return { reason: `@@${command[1]} is a RisuAI command` };
  let flags = "g";
  if (script.ableFlag === true) flags = (typeof script.flag === "string" ? script.flag : "").replace(/<[^>]*>/g, "").trim() || "g";
  flags = [...new Set([...flags].filter((c) => "dgimsuvy".includes(c)))].join("") || "u";
  let replace = out.replace(/\$n/g, () => "\n");
  if (script.type !== "edittrans") {
    replace = replace.replace(/\{\{data\}\}/g, () => "$&");
    if (out.endsWith(">")) replace += "\n";
  }
  const s: JsonObject = {};
  if (typeof script.comment === "string" && script.comment !== "") s.name = script.comment;
  Object.assign(s, { find: `/${script.in}/${flags}`, replace, targets: [...kind.targets], mode: kind.mode });
  return { scripts: [s] };
}

/** F.2 and F.3 on a lifted (non-V4) card: `data` is the conversion's own copy and is changed in place. */
export function applyAppendixFCard(data: JsonObject, rec: Recorder): void {
  const ext0 = dictOf(data.extensions);
  const risu = dictOf(ext0.risuai);

  if (data.license === undefined) {
    const license = risuLicense(risu.license);
    if (license) {
      data.license = license;
      rec.add({ step: "appendix-f.risu-license", kind: "judgement", path: "/data/license", before: undefined, after: license,
        specRef: "App. F.2", message: `RisuAI's licence "${String(risu.license)}" was read as ${String(license.id)}.`,
        alternatives: [{ label: "Leave the licence unset", apply: [setOrRemove("/data/license", undefined)] }] });
    } else if (license === null) {
      rec.add({ step: "appendix-f.risu-license", kind: "info", path: "/data/license", before: undefined, after: undefined,
        specRef: "App. F.2", message: `RisuAI's licence ${JSON.stringify(risu.license)} has no V4 form; it stays in extensions.risuai.` });
    }
  }

  if (data.variables === undefined && typeof risu.defaultVariables === "string") {
    const variables = parseDefaultVariables(risu.defaultVariables);
    if (Object.keys(variables).length) {
      data.variables = variables;
      markDerived(data, "variables");
      rec.add({ step: "appendix-f.risu-variables", kind: "mechanical", path: "/data/variables", before: undefined, after: variables,
        specRef: "App. F.2, §12", message: "RisuAI's defaultVariables became the card's variables (they also stay in extensions.risuai)." });
    }
  }

  if (!isObject(data.extensions)) return;
  const ext = data.extensions;
  const stList = Array.isArray(ext.regex_scripts) ? ext.regex_scripts : undefined;
  const risuExt = isObject(ext.risuai) ? ext.risuai : undefined;
  const risuList = risuExt && Array.isArray(risuExt.customScripts) ? risuExt.customScripts : undefined;
  if (!stList && !risuList) return;

  const converted: JsonObject[] = [];
  const reasons: string[] = [];
  const dropped: { at: string; value: Json }[] = [];
  const split = (list: Json[], convert: (s: Json) => Converted, who: string, flagAt?: (i: number) => string): Json[] =>
    list.filter((s, i) => {
      const r = convert(s);
      if ("scripts" in r) {
        converted.push(...r.scripts);
        if (flagAt && risuFlagDropped(s)) dropped.push({ at: flagAt(i), value: (s as JsonObject).flag! });
        return false;
      }
      reasons.push(`${who} script ${i + 1}: ${r.reason}`);
      return true;
    });
  const stLeft = stList && split(stList, stScript, "SillyTavern");
  const risuLeft = risuList && split(risuList, risuScript, "RisuAI",
    (i) => pointer("data", "extensions", "risuai", "customScripts", i, "flag"));
  if (!converted.length) {
    if (reasons.length) {
      rec.add({ step: "appendix-f.scripts", kind: "info", path: "/data/extensions", before: undefined, after: undefined,
        specRef: "App. F.3", message: `No script could be converted: ${reasons.join("; ")}.` });
    }
    return;
  }

  const beforeScripts = data.scripts === undefined ? undefined : clone(data.scripts);
  const undo: PatchOp[] = [setOrRemove("/data/scripts", beforeScripts)];
  const nextExt: JsonObject = { ...ext };
  if (stLeft && stList && stLeft.length !== stList.length) {
    nextExt.regex_scripts = stLeft;
    undo.push({ op: "add", path: "/data/extensions/regex_scripts", value: clone(stList) });
  }
  if (risuLeft && risuList && risuExt && risuLeft.length !== risuList.length) {
    nextExt.risuai = { ...risuExt, customScripts: risuLeft };
    undo.push({ op: "add", path: "/data/extensions/risuai/customScripts", value: clone(risuList) });
  }
  data.extensions = nextExt;
  data.scripts = [...listed(beforeScripts), ...converted];
  for (const d of dropped) {
    keepOriginal(data, d.at, d.value);
    // The kept copy stays when the judgement is rejected (the loss is real in the report either way; after a
    // reject the flag is then merely duplicated in customScripts).
    rec.add({ step: "appendix-f.scripts-flag", kind: "loss", path: d.at, before: d.value, after: undefined, specRef: "App. F.3",
      message: "A RisuAI script's flag held something V4 has no place for (its <…> commands, or the whole flag while ableFlag isn't true); the flag is kept in extensions.ccedit." });
  }
  rec.add({ step: "appendix-f.scripts", kind: "judgement", path: "/data/scripts", before: beforeScripts, after: data.scripts,
    specRef: "App. F.3, §11",
    message: `${converted.length} text-replacement script${converted.length === 1 ? "" : "s"} became V4 scripts.${reasons.length ? ` Not converted, left where they were: ${reasons.join("; ")}.` : ""}`,
    alternatives: [{ label: "Leave the scripts in their applications' lists", apply: undo }] });
}
