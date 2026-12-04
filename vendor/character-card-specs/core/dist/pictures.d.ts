/**
 * V4 §5.6: which of a card's picture prompts to use for a model. Mirrors
 * packages/python/core/src/character_card_specs/pictures.py.
 *
 * The choice is the application's (§5.6 gives it as SHOULD): this is the order the specification recommends, for an
 * application that wants it. It reads the card tolerantly (§2.3) and never changes it.
 */
import { type Obj } from "./json.js";
/** Appendix G: the family whose entry a family without one of its own uses. */
export declare const FAMILY_FALLBACK: Readonly<Record<string, string>>;
/** Appendix B: other expression names, read as one of the eight of §7.5. */
export declare const EMOTION_NAMES: ReadonlyMap<string, string>;
export type PictureSource = "engine" | "top" | "appearance";
/**
 * What to draw with. `source` says where `positive` came from; `engine` is the key of the entry chosen.
 * `seed`, `loras` and `settings` are filled only when `exact` (the entry names the file drawn with).
 */
export interface PictureChoice {
    positive: string | null;
    negative: string | null;
    emotionText: string | null;
    source: PictureSource | null;
    engine: string | null;
    exact: boolean;
    model: Obj | null;
    seed: number | null;
    loras: Obj[];
    settings: Obj;
}
export interface PictureOptions {
    family?: string;
    sha256?: string;
    emotion?: string;
}
/**
 * §5.6's order for a V4 card: the entry of `engines` whose `model.sha256` is the file drawn with (`sha256`, the
 * whole hash or its first 10 characters or more), else the entry of the model's `family` or of the family it falls
 * back to (Appendix G), else the top level. Fields the entry lacks come from the top level, and a `positive` found
 * nowhere from `appearance`. `emotion` is an expression name, read as one of the eight (Appendix B) when the card
 * has no text under the name itself.
 */
export declare function choosePicturePrompt(card: unknown, options?: PictureOptions): PictureChoice;
