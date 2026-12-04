/**
 * V4 §5.6: which of a card's picture prompts to use for a model. Mirrors
 * packages/python/core/src/character_card_specs/pictures.py.
 *
 * The choice is the application's (§5.6 gives it as SHOULD): this is the order the specification recommends, for an
 * application that wants it. It reads the card tolerantly (§2.3) and never changes it.
 */
import { clone, hasKey, isObject, setKey } from "./json.js";
/** Appendix G: the family whose entry a family without one of its own uses. */
export const FAMILY_FALLBACK = { pony: "sdxl", illustrious: "sdxl", noobai: "illustrious" };
/** Appendix B: other expression names, read as one of the eight of §7.5. */
export const EMOTION_NAMES = new Map(Object.entries({
    neutral: "default idle normal calm realization curiosity confusion",
    happy: "joy smile amusement excitement optimism approval admiration gratitude pride relief",
    sad: "sadness cry grief disappointment remorse",
    angry: "anger mad annoyance disapproval disgust",
    surprised: "surprise shock",
    embarrassed: "embarrassment blush shy flustered nervousness",
    scared: "fear afraid",
    loving: "love affection caring desire",
}).flatMap(([name, aliases]) => aliases.split(" ").map(alias => [alias, name])));
/** The keys of an entry that are not one of its family's settings. */
const ENTRY_FIELDS = new Set(["positive", "negative", "emotions", "model", "loras", "seed"]);
const MAX_SEED = 2 ** 53 - 1;
/** A hash given to match a file: at least the 10 characters picture tools show, at most the whole hash. */
const HASH = /^[0-9a-f]{10,64}$/;
const obj = (v) => (isObject(v) ? v : {});
/** A field that is a string with something in it; anything else is absent. */
const text = (o, key) => {
    const v = hasKey(o, key) ? o[key] : undefined;
    return typeof v === "string" && v !== "" ? v : null;
};
function byHash(engines, sha256) {
    if (typeof sha256 !== "string")
        return null;
    const want = sha256.trim().toLowerCase();
    if (!HASH.test(want))
        return null;
    for (const [key, entry] of engines) {
        const have = obj(hasKey(entry, "model") ? entry.model : undefined).sha256;
        if (typeof have === "string" && have.length === 64 && have.toLowerCase().startsWith(want))
            return key;
    }
    return null;
}
function byFamily(engines, family) {
    const seen = new Set();
    let f = typeof family === "string" ? family.trim().toLowerCase() : undefined;
    while (f && !seen.has(f)) {
        if (engines.has(f))
            return f;
        seen.add(f);
        f = hasKey(FAMILY_FALLBACK, f) ? FAMILY_FALLBACK[f] : undefined;
    }
    return null;
}
function emotionText(levels, emotion) {
    if (typeof emotion !== "string" || !emotion.trim())
        return null;
    const name = emotion.trim().toLowerCase();
    for (const n of new Set([name, EMOTION_NAMES.get(name) ?? name])) {
        for (const level of levels) {
            const t = text(obj(hasKey(level, "emotions") ? level.emotions : undefined), n);
            if (t !== null)
                return t;
        }
    }
    return null;
}
const seedOf = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_SEED ? v + 0 : null;
/**
 * §5.6's order for a V4 card: the entry of `engines` whose `model.sha256` is the file drawn with (`sha256`, the
 * whole hash or its first 10 characters or more), else the entry of the model's `family` or of the family it falls
 * back to (Appendix G), else the top level. Fields the entry lacks come from the top level, and a `positive` found
 * nowhere from `appearance`. `emotion` is an expression name, read as one of the eight (Appendix B) when the card
 * has no text under the name itself.
 */
export function choosePicturePrompt(card, options = {}) {
    const data = isObject(card) ? obj(hasKey(card, "data") ? card.data : undefined) : {};
    const top = obj(hasKey(data, "picture_prompt") ? data.picture_prompt : undefined);
    const engines = new Map();
    const all = obj(hasKey(top, "engines") ? top.engines : undefined);
    for (const k of Object.keys(all)) {
        const v = all[k];
        if (isObject(v))
            engines.set(k, v);
    }
    let key = byHash(engines, options.sha256);
    const exact = key !== null;
    key ??= byFamily(engines, options.family);
    const entry = key !== null ? engines.get(key) ?? {} : {};
    let positive = null;
    let source = null;
    const steps = [["engine", entry, "positive"], ["top", top, "positive"], ["appearance", data, "appearance"]];
    for (const [where, o, k] of steps) {
        positive = text(o, k);
        if (positive !== null) {
            source = where;
            break;
        }
    }
    const model = hasKey(entry, "model") ? entry.model : undefined;
    const loras = hasKey(entry, "loras") ? entry.loras : undefined;
    const settings = {};
    if (exact)
        for (const k of Object.keys(entry))
            if (!ENTRY_FIELDS.has(k))
                setKey(settings, k, clone(entry[k]));
    return {
        positive,
        negative: text(entry, "negative") ?? text(top, "negative"),
        emotionText: emotionText([entry, top], options.emotion),
        source,
        engine: key,
        exact,
        model: isObject(model) ? clone(model) : null,
        seed: exact ? seedOf(hasKey(entry, "seed") ? entry.seed : undefined) : null,
        loras: exact && Array.isArray(loras) ? loras.filter(isObject).map(x => clone(x)) : [],
        settings,
    };
}
