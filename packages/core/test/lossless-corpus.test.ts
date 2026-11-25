// Phase 13: which fixtures/spec/invalid files are still schema-invalid after a lift with extras on. Each is listed with
// the first schema error's pointer and the reason no lossless repair exists. The list may only shrink: an unlisted
// invalid file fails, and so does a listed file that has become valid or fails elsewhere.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { liftJson, ReadError, validate } from "../src/index.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const INVALID = "fixtures/spec/invalid";

interface StillInvalid { file: string; pointer: string; reason: string }

/** `file` is relative to fixtures/spec/invalid. */
const STILL_INVALID: StillInvalid[] = [
  { file: "v2/book-recursive-not-boolean.json", pointer: "/data/character_book/recursive_scanning", reason: "recursive_scanning is not true or false: the intended value cannot be known" },
  { file: "v3/asset-missing-ext.json", pointer: "/data/assets/1", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v3/asset-missing-name.json", pointer: "/data/assets/1", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v3/asset-missing-type.json", pointer: "/data/assets/1", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v3/asset-missing-uri.json", pointer: "/data/assets/1", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v3/asset-uri-not-string.json", pointer: "/data/assets/1/uri", reason: "an asset's uri or type that is empty or not text cannot be invented; dropping the asset loses it" },
  { file: "v3/assets-not-array.json", pointer: "/data/assets", reason: "assets is not a list: there is no asset list to repair, and the value would be lost" },
  { file: "v3/creation-date-string.json", pointer: "/data/creation_date", reason: "a date that is text but no number (a date string, or a negative number): reading it as a Unix time would be a guess" },
  { file: "v3/modification-date-string.json", pointer: "/data/modification_date", reason: "a date that is text but no number (a date string, or a negative number): reading it as a Unix time would be a guess" },
  { file: "v3/nickname-not-string.json", pointer: "/data/nickname", reason: "a card field of the wrong type; the intended value cannot be known" },
  { file: "v3.1/asset-info-bad-lang.json", pointer: "/data/assets/0/lang", reason: "a language that is no tag even normalised (not en_US/EN-us form); no lossless form" },
  { file: "v3.1/depth-prompt-bad-role.json", pointer: "/data/depth_prompt/role", reason: "role is not system, user or assistant: the intended role cannot be known" },
  { file: "v3.1/entry-localizations-keys-not-array.json", pointer: "/data/character_book/entries/0/localizations/fr/keys", reason: "an entry locale with a field of the wrong kind or decorators in its content; repairing it would lose translation text" },
  { file: "v3.1/license-empty-id.json", pointer: "/data/license/id", reason: "a license without a usable id, or a url that is not https: rewriting it would change what it says" },
  { file: "v3.1/license-missing-id.json", pointer: "/data/license", reason: "a license without a usable id, or a url that is not https: rewriting it would change what it says" },
  { file: "v3.1/license-url-http.json", pointer: "/data/license/url", reason: "a license without a usable id, or a url that is not https: rewriting it would change what it says" },
  { file: "v3.1/localization-bad-origin.json", pointer: "/data/localizations/fr/meta/origin", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v3.1/localization-greetings-not-array.json", pointer: "/data/localizations/fr/alternate_greetings", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v3.1/localization-meta-missing-origin.json", pointer: "/data/localizations/fr/meta", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v3.1/localization-name-not-string.json", pointer: "/data/localizations/fr/name", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v3.1/narration-bad-person.json", pointer: "/data/narration/person", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v3.1/narration-bad-tense.json", pointer: "/data/narration/tense", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v3.1/user-pov-bad-gender.json", pointer: "/data/user_pov/genders/1", reason: "a user_pov value that is not an allowed gender or text: the intended value cannot be known" },
  { file: "v3.1/user-pov-role-not-string.json", pointer: "/data/user_pov/role", reason: "a user_pov value that is not an allowed gender or text: the intended value cannot be known" },
  { file: "v4/appearance-not-string.json", pointer: "/data/appearance", reason: "a card field of the wrong type; the intended value cannot be known" },
  { file: "v4/asset-bad-lang.json", pointer: "/data/assets/0/lang", reason: "a language that is no tag even normalised (not en_US/EN-us form); no lossless form" },
  { file: "v4/asset-bad-rating.json", pointer: "/data/assets/0/rating", reason: "an asset's optional field of the wrong value (rating, license, variant_of): the right value cannot be known" },
  { file: "v4/asset-license-missing-id.json", pointer: "/data/assets/0/license", reason: "an asset's optional field of the wrong value (rating, license, variant_of): the right value cannot be known" },
  { file: "v4/asset-localization-alt-not-string.json", pointer: "/data/assets/0/localizations/fr/alt", reason: "an asset locale key or text with no lossless form; the translation would be lost" },
  { file: "v4/asset-localization-bad-key.json", pointer: "/data/assets/0/localizations", reason: "an asset locale key or text with no lossless form; the translation would be lost" },
  { file: "v4/asset-missing-ext.json", pointer: "/data/assets/0", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v4/asset-missing-name.json", pointer: "/data/assets/0", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v4/asset-missing-type.json", pointer: "/data/assets/0", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v4/asset-missing-uri.json", pointer: "/data/assets/0", reason: "an asset missing a required key: a name, type, uri or ext cannot be invented, and dropping the asset loses it" },
  { file: "v4/asset-type-empty.json", pointer: "/data/assets/0/type", reason: "an asset's uri or type that is empty or not text cannot be invented; dropping the asset loses it" },
  { file: "v4/asset-uri-empty.json", pointer: "/data/assets/0/uri", reason: "an asset's uri or type that is empty or not text cannot be invented; dropping the asset loses it" },
  { file: "v4/asset-variant-of-not-string.json", pointer: "/data/assets/0/variant_of", reason: "an asset's optional field of the wrong value (rating, license, variant_of): the right value cannot be known" },
  { file: "v4/assets-not-array.json", pointer: "/data/assets", reason: "assets is not a list: there is no asset list to repair, and the value would be lost" },
  { file: "v4/book-localization-name-not-string.json", pointer: "/data/character_book/localizations/fr/name", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/book-scan-depth-negative.json", pointer: "/data/character_book/scan_depth", reason: "a negative number: it stays as written (the schema wants 0 or more)" },
  { file: "v4/book-token-budget-negative.json", pointer: "/data/character_book/token_budget", reason: "a negative number: it stays as written (the schema wants 0 or more)" },
  { file: "v4/characters-adult-string.json", pointer: "/data/characters_adult", reason: "a card field of the wrong type; the intended value cannot be known" },
  { file: "v4/content-warning-empty.json", pointer: "/data/content_warnings/0", reason: "an empty content warning; removing it changes the list" },
  { file: "v4/creation-date-negative.json", pointer: "/data/creation_date", reason: "a date that is text but no number (a date string, or a negative number): reading it as a Unix time would be a guess" },
  { file: "v4/depth-prompt-bad-role.json", pointer: "/data/depth_prompt/role", reason: "role is not system, user or assistant: the intended role cannot be known" },
  { file: "v4/entry-localization-additional-keys-not-array.json", pointer: "/data/character_book/entries/0/localizations/fr/additional_keys", reason: "an entry locale with a field of the wrong kind or decorators in its content; repairing it would lose translation text" },
  { file: "v4/entry-localization-bad-base-hash.json", pointer: "/data/character_book/entries/0/localizations/fr/base_hash", reason: "an entry locale with a field of the wrong kind or decorators in its content; repairing it would lose translation text" },
  { file: "v4/entry-localization-content-decorator.json", pointer: "/data/character_book/entries/0/localizations/fr/content", reason: "an entry locale with a field of the wrong kind or decorators in its content; repairing it would lose translation text" },
  { file: "v4/license-missing-id.json", pointer: "/data/license", reason: "a license without a usable id, or a url that is not https: rewriting it would change what it says" },
  { file: "v4/license-url-http.json", pointer: "/data/license/url", reason: "a license without a usable id, or a url that is not https: rewriting it would change what it says" },
  { file: "v4/localization-bad-base-hash.json", pointer: "/data/localizations/fr/meta/base_hashes/description", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/localization-bad-origin.json", pointer: "/data/localizations/fr/meta/origin", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/localization-base-hash-array-bad.json", pointer: "/data/localizations/fr/meta/base_hashes/alternate_greetings", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/localization-base-hash-uppercase.json", pointer: "/data/localizations/fr/meta/base_hashes/description", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/localization-based-on-negative.json", pointer: "/data/localizations/fr/meta/based_on", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/localization-greetings-not-array.json", pointer: "/data/localizations/fr/alternate_greetings", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/localization-missing-origin.json", pointer: "/data/localizations/fr/meta", reason: "a card or book locale with a field of the wrong kind (meta, hashes, greetings, name); repairing it would lose translation data" },
  { file: "v4/modification-date-negative.json", pointer: "/data/modification_date", reason: "a date that is text but no number (a date string, or a negative number): reading it as a Unix time would be a guess" },
  { file: "v4/narration-bad-person.json", pointer: "/data/narration/person", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4/narration-bad-tense.json", pointer: "/data/narration/tense", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4/picture-prompt-positive-not-string.json", pointer: "/data/picture_prompt/positive", reason: "a picture_prompt or variables value that is not text; converting it would be a guess" },
  { file: "v4/rating-bad.json", pointer: "/data/rating", reason: "a card field of the wrong type; the intended value cannot be known" },
  { file: "v4/script-bad-lang.json", pointer: "/data/scripts/0/lang", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-bad-mode.json", pointer: "/data/scripts/0/mode", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-find-not-regex-form.json", pointer: "/data/scripts/0/find", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-max-depth-negative.json", pointer: "/data/scripts/0/max_depth", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-min-depth-negative.json", pointer: "/data/scripts/0/min_depth", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-missing-find.json", pointer: "/data/scripts/0", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-missing-mode.json", pointer: "/data/scripts/0", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-missing-replace.json", pointer: "/data/scripts/0", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-missing-targets.json", pointer: "/data/scripts/0", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-targets-bad.json", pointer: "/data/scripts/0/targets/0", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/script-targets-empty.json", pointer: "/data/scripts/0/targets", reason: "a script that is malformed (missing key, bad regex form, bad mode, bad target, negative depth, bad lang); a repair would change or disable the rule" },
  { file: "v4/user-pov-bad-gender.json", pointer: "/data/user_pov/genders/0", reason: "a user_pov value that is not an allowed gender or text: the intended value cannot be known" },
  { file: "v4/variables-value-not-string.json", pointer: "/data/variables/mood", reason: "a picture_prompt or variables value that is not text; converting it would be a guess" },
  { file: "v4/voice-bad-age.json", pointer: "/data/voice/age", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4/voice-bad-gender.json", pointer: "/data/voice/gender", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4/voice-bad-pace.json", pointer: "/data/voice/pace", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4/voice-bad-pitch.json", pointer: "/data/voice/pitch", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4/voice-engines-value-not-object.json", pointer: "/data/voice/engines/example-engine", reason: "a narration or voice value outside its allowed list: the intended value cannot be known" },
  { file: "v4-lorebook/entry-localization-content-decorator.json", pointer: "/data/entries/0/localizations/fr/content", reason: "an entry locale with a field of the wrong kind or decorators in its content; repairing it would lose translation text" },
];

/** Files ccedit refuses to read (a ReadError): never lifted, so nothing to repair. Any other file whose lift throws, or
 * a listed one that no longer throws, fails the test. */
const REFUSED = ["v1/missing-name.json", "v1/not-an-object.json", "v2/missing-spec.json", "v3/missing-spec.json", "v3-lorebook/missing-spec.json"];

function walk(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).sort().flatMap((name) => {
    const rel = `${dir}/${name}`;
    return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel];
  });
}

/** The first schema error's pointer of each invalid card or lorebook that a lift with extras on still leaves invalid. */
function found(): { invalid: { file: string; pointer: string }[]; refused: string[] } {
  const out: { file: string; pointer: string }[] = [];
  const refused: string[] = [];
  for (const rel of walk(INVALID).filter((f) => f.endsWith(".json") && !f.endsWith(".expect.json"))) {
    let lifted;
    try {
      lifted = liftJson(JSON.parse(readFileSync(join(ROOT, rel), "utf8")));
    } catch (e) {
      if (!(e instanceof ReadError)) throw e;
      refused.push(rel.slice(INVALID.length + 1)); // refused, never lifted
      continue;
    }
    const errors = validate(lifted.doc, lifted.kind).filter((d) => d.rule === "schema" && d.severity === "error");
    if (errors.length) out.push({ file: rel.slice(INVALID.length + 1), pointer: errors[0]!.path });
  }
  return { invalid: out, refused };
}

describe("fixtures/spec/invalid after a lift with extras on", () => {
  test("exactly the listed files are still schema-invalid, at the listed pointers", () => {
    expect(found().invalid).toEqual(STILL_INVALID.map(({ file, pointer }) => ({ file, pointer })));
  });
  test("exactly the listed files are refused, and no other lift throws", () => {
    expect(found().refused).toEqual(REFUSED);
  });
  test("every listed file gives its reason", () => {
    for (const row of STILL_INVALID) expect(row.reason.length, row.file).toBeGreaterThan(10);
  });
});
