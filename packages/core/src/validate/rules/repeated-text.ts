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

function places(doc: Parameters<LintRule["check"]>[0], kind: "card" | "lorebook"): Place[] {
  const out: Place[] = [];
  const add = (path: string, label: string, text: unknown, entry = false) => {
    if (typeof text === "string" && text.length <= MAX_CHARS) out.push({ path, label, entry, sentences: sentencesOf(text) });
  };
  const data = cardData(doc, kind);
  if (!data) return [];
  for (const key of BEFORE_GREETINGS) add(pointer("data", key), key, data[key]);
  for (const key of GREETINGS) {
    const list = data[key];
    if (Array.isArray(list)) list.forEach((g, i) => add(pointer("data", key, i), `${key}[${i}]`, g));
  }
  for (const key of AFTER_GREETINGS) add(pointer("data", key), key, data[key]);
  for (const { entry, path } of entriesOf(doc, kind)) {
    if (typeof entry.content === "string") add(`${path}/content`, path, splitV4(entry.content).body, true);
  }
  return out;
}

const quote = (s: string): string => {
  const chars = Array.from(s);
  return chars.length > QUOTE_CHARS ? `${chars.slice(0, QUOTE_CHARS).join("")}…` : s;
};

/** The same sentence of 8 or more words in two of the card's fields, or in a field and a lorebook entry (spec §6).
 * Which copy should go is the author's call, so there is no quick fix. */
export const repeatedText: LintRule = {
  id: ID,
  check(doc, kind) {
    const all = places(doc, kind);
    const out: Diagnostic[] = [];
    all.forEach((later, j) => {
      for (const earlier of all.slice(0, j)) {
        if (earlier.entry && later.entry) continue;
        const shared = [...later.sentences].filter(([key]) => earlier.sentences.has(key));
        if (!shared.length) continue;
        const more = shared.length - 1;
        out.push({ rule: ID, severity: "warning", path: later.path,
          message: `This sentence also appears in ${earlier.label}: “${quote(shared[0]![1])}”${more ? ` (and ${more} more repeated sentence${more === 1 ? "" : "s"})` : ""}` });
      }
    });
    return out;
  },
};
