import type { Json } from "@ccedit/core";

/** How a setting's text is read: auto (a number, then true/false, else text), text, or JSON. */
export type SettingMode = "auto" | "text" | "json";
export type ReadSetting = { ok: true; value: Json } | { ok: false; problem: string };

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Auto mode: a number, then true/false, else the text itself. */
export function readAuto(text: string): Json {
  const t = text.trim();
  if (NUMBER.test(t) && Number.isFinite(Number(t))) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  return text;
}

/** The value a setting row's text stands for. */
export function readSetting(text: string, mode: SettingMode): ReadSetting {
  if (mode === "json") {
    try { return { ok: true, value: JSON.parse(text) as Json }; } catch { return { ok: false, problem: "Not valid JSON." }; }
  }
  return { ok: true, value: mode === "text" ? text : readAuto(text) };
}

/** How a stored setting shows: its text, and the mode that reads that text back as the same value. */
export function showSetting(v: Json): { text: string; mode: SettingMode } {
  if (typeof v === "number" || typeof v === "boolean") return { text: String(v), mode: "auto" };
  if (typeof v === "string") return { text: v, mode: typeof readAuto(v) !== "string" ? "text" : "auto" };
  return { text: JSON.stringify(v), mode: "json" };
}
