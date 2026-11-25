/** The decorators of V4 §9.3: what each one's value looks like, and the rules that order some of them. */
export type ArgShape = "none" | "int" | "number" | "list" | "enum" | "text";

export interface KnownDecorator {
  name: string;
  shape: ArgShape;
  /** For "enum": the values the specification names. */
  values?: readonly string[];
  group?: "placement" | "forcing" | "recursion" | "matching" | "keys" | "other";
  specRef: string;
}

const TABLE = [
  // When the entry matches (§9.3, first table).
  { name: "activate", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "dont_activate", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "activate_only_after", shape: "int", group: "other", specRef: "§9.3" },
  { name: "activate_only_every", shape: "int", group: "other", specRef: "§9.3" },
  { name: "keep_activate_after_match", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "dont_activate_after_match", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "is_greeting", shape: "int", group: "other", specRef: "§9.3, §5.3" },
  { name: "is_user_icon", shape: "text", group: "other", specRef: "§9.3" },
  { name: "additional_keys", shape: "list", group: "keys", specRef: "§9.3, §8.6" },
  { name: "exclude_keys", shape: "list", group: "keys", specRef: "§9.3" },
  { name: "scan_depth", shape: "int", group: "other", specRef: "§9.3" },
  { name: "instruct_scan_depth", shape: "int", group: "other", specRef: "§9.3" },
  { name: "exclude_keys_all", shape: "list", group: "keys", specRef: "§9.3" },
  { name: "match_full_word", shape: "none", group: "matching", specRef: "§9.3" },
  { name: "match_partial_word", shape: "none", group: "matching", specRef: "§9.3" },
  { name: "probability", shape: "int", group: "other", specRef: "§9.3" },
  { name: "recursive", shape: "none", group: "recursion", specRef: "§9.3, §8.1" },
  { name: "unrecursive", shape: "none", group: "recursion", specRef: "§9.3, §8.1" },
  { name: "no_recursive_search", shape: "none", group: "recursion", specRef: "§9.3" },
  // Where the text goes (§9.3, second table).
  {
    name: "position", shape: "enum", group: "placement", specRef: "§9.3",
    values: ["before_char", "after_char", "before_desc", "after_desc", "personality", "scenario"],
  },
  { name: "depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "reverse_depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "instruct_depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "reverse_instruct_depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "role", shape: "enum", group: "placement", specRef: "§9.3", values: ["system", "user", "assistant"] },
  // Other (§9.3, third table).
  { name: "ignore_on_max_context", shape: "none", group: "other", specRef: "§9.3, §8.5" },
  { name: "disable_ui_prompt", shape: "enum", group: "other", specRef: "§9.3", values: ["system_prompt", "post_history_instructions"] },
] as const satisfies readonly KnownDecorator[];

export const KNOWN_DECORATORS: readonly KnownDecorator[] = TABLE;
export type KnownDecoratorName = (typeof TABLE)[number]["name"];

const BY_NAME = new Map<string, KnownDecorator>(KNOWN_DECORATORS.map((d) => [d.name, d]));

export function knownDecorator(name: string): KnownDecorator | undefined {
  return BY_NAME.get(name);
}

export const isKnownDecorator = (name: string): name is KnownDecoratorName => BY_NAME.has(name);

/** The forcing decorators in the order that decides (§9.3): the first that applies wins, the others are set aside.
 * The two "after match" ones count only for an entry that has matched before. */
export const FORCING_ORDER: readonly KnownDecoratorName[] = ["activate", "dont_activate", "dont_activate_after_match", "keep_activate_after_match"];

/** Placement (§9.3 "Which one applies"): the first rank the application can apply is used, the others set aside.
 * Within a rank, the chat-context form comes first and the text-context form second. */
export const PLACEMENT_ORDER: readonly (readonly KnownDecoratorName[])[] = [["position"], ["depth", "instruct_depth"], ["reverse_depth", "reverse_instruct_depth"]];

/** The one decorator that may appear more than once, each line a condition of its own (§9.3). */
export const REPEATABLE: readonly KnownDecoratorName[] = ["additional_keys"];

/** Enums whose list the specification leaves open: an application MAY define values of its own (§9.3). */
export const OPEN_ENUMS: readonly KnownDecoratorName[] = ["position", "disable_ui_prompt"];

/** Pairs an entry SHOULD NOT have both of; the first in the run is used and the other set aside (§9.3). */
export const EXCLUSIVE_PAIRS: readonly (readonly [KnownDecoratorName, KnownDecoratorName])[] = [
  ["match_full_word", "match_partial_word"],
  ["recursive", "unrecursive"],
];

const WHOLE = /^-?\d+$/;

/** Why `args` (as parseRun gives them) are not a valid value for `d`, or undefined when they are (§9.1, §9.3). */
export function argProblem(d: KnownDecorator, args: readonly string[]): string | undefined {
  const one = args.length === 1 ? args[0]!.trim() : undefined;
  switch (d.shape) {
    case "none":
      return args.length === 0 ? undefined : `@@${d.name} takes no value.`;
    case "int":
      return one !== undefined && WHOLE.test(one) ? undefined : `@@${d.name} takes a whole number.`;
    case "number":
      return one !== undefined && one !== "" && Number.isFinite(Number(one)) ? undefined : `@@${d.name} takes a number.`;
    case "list":
      // Empty items are kept (packages/CHOICES.md, "Lists"), so a list is wrong only when no item has text; empty
      // items beside others are the decorator-empty-list-item warning.
      return args.some((a) => a.trim() !== "") ? undefined : `@@${d.name} takes a list of keys.`;
    case "text":
      return one ? undefined : `@@${d.name} takes a value.`;
    case "enum": {
      const values = d.values ?? [];
      if (one === undefined || one === "") return `@@${d.name} takes one of ${values.join(", ")}.`;
      if (values.includes(one) || (OPEN_ENUMS as readonly string[]).includes(d.name)) return undefined;
      return `@@${d.name} takes one of ${values.join(", ")}.`;
    }
  }
}
