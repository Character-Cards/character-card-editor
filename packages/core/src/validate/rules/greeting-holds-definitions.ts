import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "greeting-holds-definitions";
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
/** Only this much of a greeting is scanned. */
const MAX_CHARS = 200_000;
/** A greeting longer than this is reported on its length alone. */
const LONG = 6000;
/** Distinct labelled lines, or section headings, that make a greeting read like a character sheet. */
const MIN_LABELS = 3;
const MIN_HEADINGS = 2;
/** W++ attributes (`Age("21")`) in one greeting that make a sheet. */
const MIN_WPP = 3;
const SHOWN = 5;

type Target = "description" | "personality" | "appearance" | "scenario" | "lorebook";

/** Label words → the field their text would usually go to. A label matches when any of its words is listed. */
const LABELS = new Map<string, Target>([
  ...["name", "nickname", "age", "gender", "sex", "species", "race", "occupation", "job", "background", "backstory",
    "history", "relationships", "relationship", "birthday", "origin", "family"].map((w) => [w, "description"] as const),
  ...["personality", "traits", "trait", "likes", "dislikes", "hobbies", "quirks", "fears", "goals", "mannerisms",
    "habits", "persona"].map((w) => [w, "personality"] as const),
  ...["appearance", "looks", "hair", "eyes", "eye", "height", "weight", "body", "build", "outfit", "clothing",
    "clothes", "attire", "features", "skin"].map((w) => [w, "appearance"] as const),
  ...["scenario"].map((w) => [w, "scenario"] as const),
  ...["setting", "world", "location", "lore", "faction", "factions", "kingdom", "city", "realm"].map((w) => [w, "lorebook"] as const),
]);

/** `Label:` at the start of a line: optional bullet or quote mark, optional bold, at most 40 characters of label. */
const LABEL_LINE = /^[ \t]*(?:[-*•>][ \t]*)?(?:\*\*|__)?[ \t]*([^:：\n*_]{1,40}?)[ \t]*(?:\*\*|__)?[ \t]*[:：]/;
/** A line that is only a heading: `## X`, `[X]`, `<X>`, `**X**`. */
const HEADING_LINE = /^[ \t]*(?:#{1,6}[ \t]*([^#\n]{1,40}?)[ \t]*#*|\[[ \t]*([^\]\n]{1,40}?)[ \t]*\]|<[ \t]*([^>\n/]{1,40}?)[ \t]*>|\*\*([^*\n]{1,40}?)\*\*|__([^_\n]{1,40}?)__)[ \t]*$/;
/** A bracketed run with no nested brackets (so each scan stops at the next one). */
const BRACKETED = /\[([^[\]\n]{1,2000})\]/g;
const WPP_ATTRIBUTE = /\p{L}+\s*\(\s*"/gu;

/** The field a label points to, or undefined when no word of it is a known label. "{{char}}'s" is left aside. */
function targetOf(label: string): Target | undefined {
  const words = label.toLowerCase().replace(/^\{\{(?:char|user)\}\}(?:'s|’s)?\s*/, "").split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 3) return undefined;
  for (const w of words) {
    const t = LABELS.get(w);
    if (t) return t;
  }
  return undefined;
}

const list = (names: string[]): string =>
  names.length > SHOWN ? `${names.slice(0, SHOWN).join(", ")}, …` : names.join(", ");

/** "a, b or c". */
const either = (xs: string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`);

function suggestion(targets: Set<Target>): string {
  const fields = (["description", "personality", "appearance", "scenario"] as const).filter((t) => targets.has(t));
  const world = targets.has("lorebook");
  if (fields.length === 0 && !world) return "Definitions usually belong in description, personality or appearance, and world facts in a lorebook entry.";
  if (fields.length === 0) return "World facts usually belong in a lorebook entry.";
  return `Definitions usually belong in ${either(fields)}${world ? ", and world facts in a lorebook entry" : ""}.`;
}

function check(text: string): string | undefined {
  const scanned = text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
  const labels = new Map<string, string>();
  const headings = new Map<string, string>();
  const targets = new Set<Target>();
  for (const line of scanned.split("\n")) {
    const h = HEADING_LINE.exec(line);
    const heading = h ? (h[1] ?? h[2] ?? h[3] ?? h[4] ?? h[5]) : undefined;
    const ht = heading === undefined ? undefined : targetOf(heading);
    if (heading !== undefined && ht) {
      if (!headings.has(heading.toLowerCase())) headings.set(heading.toLowerCase(), heading.trim());
      targets.add(ht);
      continue;
    }
    const m = LABEL_LINE.exec(line);
    const lt = m ? targetOf(m[1]!) : undefined;
    if (m && lt) {
      const label = m[1]!.trim();
      if (!labels.has(label.toLowerCase())) labels.set(label.toLowerCase(), label);
      targets.add(lt);
    }
  }
  let sheet = (scanned.match(WPP_ATTRIBUTE)?.length ?? 0) >= MIN_WPP;
  if (!sheet) {
    for (const [, inner] of scanned.matchAll(BRACKETED)) {
      if (inner!.split(";").filter((part) => /^[^:]{1,40}:/.test(part.trim())).length >= 2) {
        sheet = true;
        break;
      }
    }
  }
  const length = Array.from(text).length;
  const signals: string[] = [];
  const keptTargets = new Set<Target>();
  if (labels.size >= MIN_LABELS) signals.push(`${labels.size} labelled lines: ${list([...labels.values()])}`);
  if (headings.size >= MIN_HEADINGS) signals.push(`${headings.size} section headings: ${list([...headings.values()])}`);
  if (labels.size >= MIN_LABELS || headings.size >= MIN_HEADINGS) for (const t of targets) keptTargets.add(t);
  if (sheet) signals.push("a bracketed character sheet");
  if (signals.length === 0) {
    return length > LONG
      ? `This greeting is ${length.toLocaleString("en-US")} characters long; an opening message this long often holds definitions. ${suggestion(keptTargets)}`
      : undefined;
  }
  if (length > LONG) signals.push(`${length.toLocaleString("en-US")} characters long`);
  return `This greeting reads like a character sheet (${signals.join("; ")}). ${suggestion(keptTargets)}`;
}

/** A greeting that carries definitions — labelled lines, section headings, a PList or W++ sheet — or is very long:
 * text that usually belongs in description, personality, appearance, scenario or a lorebook entry. Advice only;
 * what to move is the author's call, so there is no quick fix. */
export const greetingHoldsDefinitions: LintRule = {
  id: ID,
  maxSeverity: "info",
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    const out: Diagnostic[] = [];
    const add = (path: string, text: unknown) => {
      if (typeof text !== "string") return;
      const message = check(text);
      if (message) out.push({ rule: ID, severity: "info", path, message });
    };
    add(pointer("data", "first_mes"), data.first_mes);
    for (const key of GREETINGS) {
      const greetings = data[key];
      if (Array.isArray(greetings)) greetings.forEach((g, i) => add(pointer("data", key, i), g));
    }
    return out;
  },
};
