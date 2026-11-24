import { splitV4 } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "repeated-text";
/** The card's own text, in the order places are compared (spec §6); greetings slot in after first_mes. */
const BEFORE_GREETINGS = ["description", "personality", "scenario", "system_prompt", "post_history_instructions", "first_mes"];
const GREETINGS = ["alternate_greetings", "group_only_greetings"];
const AFTER_GREETINGS = ["mes_example", "appearance"];
/** Shorter sentences are not reported. */
const MIN_WORDS = 8;
/** A text longer than this is not scanned. */
const MAX_CHARS = 200_000;
/** The texts of all places together: past this, the remaining places are not checked (one info says so). */
const BUDGET = 2_000_000;
const QUOTE_CHARS = 60;

interface Place {
  /** Diagnostic pointer. */
  path: string;
  /** How a message names it. */
  label: string;
  entry: boolean;
  /** Normalised sentence → its first original text, in the order they appear. */
  sentences: Map<string, string>;
}

/** Lower case, punctuation removed ({{char}} and {{user}} kept whole), runs of whitespace as one space. */
function normalise(sentence: string): string {
  return sentence
    .toLowerCase()
    .replace(/\{\{(char|user)\}\}|[^\p{L}\p{N}\s]/gu, (m, macro: string | undefined) => (macro ? m : ""))
    .replace(/\s+/g, " ")
    .trim();
}

/** The text's sentences of MIN_WORDS words or more, keyed by their normal form. */
function sentencesOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of text.split(/(?<=[.!?…])\s+|\n+/)) {
    const sentence = raw.trim();
    const key = normalise(sentence);
    if (key.split(" ").length >= MIN_WORDS && !out.has(key)) out.set(key, sentence);
  }
  return out;
}

/** The places in comparison order, as far as the budget reaches; `skipped` counts the ones past it, from `first`. */
function places(doc: Parameters<LintRule["check"]>[0], kind: "card" | "lorebook"): { out: Place[]; skipped: number; first?: { path: string; label: string } } {
  const out: Place[] = [];
  let total = 0;
  let skipped = 0;
  let first: { path: string; label: string } | undefined;
  const add = (path: string, label: string, text: unknown, entry = false) => {
    if (typeof text !== "string" || text.length > MAX_CHARS) return;
    if (skipped || total + text.length > BUDGET) {
      first ??= { path, label };
      skipped++;
      return;
    }
    total += text.length;
    out.push({ path, label, entry, sentences: sentencesOf(text) });
  };
  const data = cardData(doc, kind);
  if (!data) return { out, skipped };
  for (const key of BEFORE_GREETINGS) add(pointer("data", key), key, data[key]);
  for (const key of GREETINGS) {
    const list = data[key];
    if (Array.isArray(list)) list.forEach((g, i) => add(pointer("data", key, i), `${key}[${i}]`, g));
  }
  for (const key of AFTER_GREETINGS) add(pointer("data", key), key, data[key]);
  for (const { entry, path } of entriesOf(doc, kind)) {
    if (typeof entry.content === "string") add(`${path}/content`, path, splitV4(entry.content).body, true);
  }
  return first ? { out, skipped, first } : { out, skipped };
}

const quote = (s: string): string => {
  const chars = Array.from(s);
  return chars.length > QUOTE_CHARS ? `${chars.slice(0, QUOTE_CHARS).join("")}…` : s;
};

/** The same sentence of 8 or more words in two of the card's fields, or in a field and a lorebook entry (spec §6).
 * Which copy should go is the author's call, so there is no quick fix. */
export const repeatedText: LintRule = {
  id: ID,
  maxSeverity: "warning",
  check(doc, kind) {
    const { out: all, skipped, first } = places(doc, kind);
    const out: Diagnostic[] = [];
    // Entries are compared with fields, never with each other, and fields come first: so only field places are
    // indexed (sentence → the field places holding it), and every place looks its sentences up once.
    const fields = new Map<string, number[]>();
    all.forEach((later, j) => {
      const shared = new Map<number, string[]>();
      for (const [key, text] of later.sentences) {
        for (const i of fields.get(key) ?? []) {
          const list = shared.get(i);
          if (list) list.push(text);
          else shared.set(i, [text]);
        }
      }
      for (const i of [...shared.keys()].sort((x, y) => x - y)) {
        const texts = shared.get(i)!;
        const more = texts.length - 1;
        out.push({ rule: ID, severity: "warning", path: later.path,
          message: `This sentence also appears in ${all[i]!.label}: “${quote(texts[0]!)}”${more ? ` (and ${more} more repeated sentence${more === 1 ? "" : "s"})` : ""}` });
      }
      if (!later.entry) {
        for (const key of later.sentences.keys()) {
          const list = fields.get(key);
          if (list) list.push(j);
          else fields.set(key, [j]);
        }
      }
    });
    if (first) {
      out.push({ rule: ID, severity: "info", path: first.path,
        message: `The card's texts pass 2,000,000 characters in all, so ${skipped} place${skipped === 1 ? "" : "s"} from ${first.label} on ${skipped === 1 ? "was" : "were"} not checked for repeated sentences.` });
    }
    return out;
  },
};
