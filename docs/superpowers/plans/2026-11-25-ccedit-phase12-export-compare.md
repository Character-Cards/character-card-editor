# V3X export: ccedit vs fixtures/export (spec HEAD 6cabd10)

Method: `v4AsV3(input, "card", {v4Only:"drop"})` (and `"keep"`, identical after `extensions.ccedit` is removed everywhere, as golden-down.test.ts does), compared with expected.json as JSON values; the report compared by pointer set (kind mapping: ref dropped/changed vs ccedit loss/info; a ccedit change counts at its V4 pointer). Files: `writeCard(input, binaries, fmt, {target:"v4+v31"})` then chunk/entry layout read back. Class: (a) rule difference, (b) deliberate ccedit choice, (c) comparison shape/format, (d) other. "tolerated" = the case has input-tolerated.md (input is not valid V4).

JSON cases: 113; pass doc and report pointers: 41; differ: 72.
Of the differing: valid-input 28, tolerated-input 44.

## By V3X step (differing cases)

- Step 1: 4: refuse-data, refuse-deep, refuse-deep-wrong-spec, refuse-spec
- Step 2: 2: creator-notes-multilingual, top-level-keys
- Step 3: 3: list-items, missing-required, wrong-types-fields
- Step 4: 1: extensions-not-object
- Step 5: 4: locale-depth-prompt-wrong-type, locale-wrong-types, localizations, localizations-wrong-types
- Step 6: 14: license, license-no-id, license-wrong-id, license-wrong-type, license-wrong-url, narration, narration-wrong-field, narration-wrong-type, talkativeness-high, talkativeness-low, talkativeness-string, user-pov-genders-not-list, user-pov-wrong-fields, user-pov-wrong-type
- Step 7: 7: depth-prompt-bad-depth, depth-prompt-bad-prompt, depth-prompt-defaults, depth-prompt-fraction, depth-prompt-no-prompt, depth-prompt-odd, depth-prompt-wrong-type
- Step 8: 7: nsfw-asset-adult-keeps, nsfw-asset-adult-skipped, rating-invalid, rating-raised-absent-adult-asset, rating-raised-general-adult-asset, rating-raised-general-mature-asset, rating-raised-mature-adult-asset
- Step 9: 1: nsfw-pov-order
- Step 9a: 3: nsfw-adult-appends, nsfw-general-removes, nsfw-mature-removes
- Step 9b: 5: pov-append, pov-empty-genders, pov-no-genders, pov-nonbinary, pov-remove
- Step 10: 10: asset-info, asset-info-legacy-pair, asset-info-wrong-types, assets-all-skipped, assets-bad-items, assets-dropped-keys, assets-not-list, assets-types, icon-main-rename, icon-two-variants-rename
- Step 10/14: 1: full
- Step 11: 3: lorebook-entries-items, lorebook-wrong-fields, lorebook-wrong-type
- Step 12: 3: entry-defaults, entry-removed-keys, entry-wrong-types
- Step 13: 1: entry-localizations-wrong
- Step 14: 2: no-place-scripts, no-place-variables
- Step 15: 1: lang-macro-not-counted

## JSON cases

| case | input | result | step | class | ccedit location | note |
|---|---|---|---|---|---|---|
| asset-info | valid | 1 doc; report: -2/+1 | V3X 10 | a | down.ts card() | asset_info claims: a later asset of the same (type,name) pair is written, ref drops its lang/variant_of |
| asset-info-legacy-pair | tolerated | 1 doc; report: -1/+1 | V3X 10 | a | down.ts card() | same, pair by written type `x-risu-asset` |
| asset-info-wrong-types | tolerated | 2 doc; report: -2/+0 | V3X 10 | a | down.ts card() | non-string lang/variant_of copied on the asset |
| assets-all-skipped | tolerated | 1 doc; report: -2/+0 | V3X 10 | a | down.ts card() | invalid asset items (non-objects, missing field) not skipped |
| assets-bad-items | tolerated | 1 doc; report: -4/+0 | V3X 10 | a | down.ts card() | same |
| assets-dropped-keys | valid | 3 doc; report: -2/+0 | V3X 10 | a | down.ts card() | unknown asset keys kept (ref drops); also no rating (8) and 3.0 vs 3.1 (15) |
| assets-empty | valid | pass | | | | |
| assets-legacy-type | tolerated | pass | | | | |
| assets-not-list | tolerated | 1 doc; report: -1/+0 | V3X 10 | a | down.ts card() | assets that is not a list is copied |
| assets-types | valid | doc ok; report: -0/+1 | V3X 10 | c | down.ts card() | doc equal; extra info report for inline -> x-risu-asset (ref: written type is not reported) |
| creator-notes-multilingual | tolerated | 1 doc; report: -1/+0 | V3X 2 | a | down.ts card() | creator_notes_multilingual is copied to the V3 data, not dropped |
| depth-prompt-bad-depth | tolerated | 2 doc; report: -1/+0 | V3X 7 | a | down.ts card() | copied as-is, no default |
| depth-prompt-bad-prompt | tolerated | 2 doc; report: -1/+0 | V3X 7 | a | down.ts card() | copied as-is, no default |
| depth-prompt-defaults | valid | 2 doc; report ok | V3X 7 | a | down.ts card() | depth 4 / role system not written out |
| depth-prompt-fraction | tolerated | 1 doc; report ok | V3X 7 | a | down.ts card() | no floor of fractional depth |
| depth-prompt-no-prompt | tolerated | 2 doc; report ok | V3X 7 | a | down.ts card() | prompt "" / role not written |
| depth-prompt-odd | tolerated | 3 doc; report: -2/+0 | V3X 7 | a | down.ts card() | no clamp of negative depth, bad role kept, extra key kept |
| depth-prompt-values | valid | pass | | | | |
| depth-prompt-wrong-type | tolerated | 1 doc; report: -1/+0 | V3X 7 | a | down.ts card() | string depth_prompt written |
| entry-decorators-copy | valid | pass | | | | |
| entry-decorators-diff | valid | pass | | | | |
| entry-defaults | tolerated | 5 doc; report ok | V3X 12 | a | down.book() | entry defaults (keys, content, use_regex, enabled, insertion_order) not filled |
| entry-end-depth | valid | pass | | | | |
| entry-extensions-localizations | valid | pass | | | | |
| entry-fields | valid | pass | | | | |
| entry-ids | valid | pass | | | | |
| entry-localizations | valid | pass | | | | |
| entry-localizations-wrong | tolerated | 5 doc; report: -5/+0 | V3X 13 | a | down.book() | entry locales copied whole; content/keys/extra not filtered |
| entry-missing-id | tolerated | pass | | | | |
| entry-removed-keys | tolerated | 4 doc; report: -4/+0 | V3X 12 | a | down.book() | position, secondary_keys, selective and unknown keys copied |
| entry-st-settings | valid | pass | | | | |
| entry-wrong-types | tolerated | 11 doc; report: -12/+0 | V3X 12 | a | down.book() | tolerant read |
| extensions-not-object | tolerated | doc ok; report: -1/+0 | V3X 4 | c | down.ts card() | doc equal (dictOf gives {}); report lacks /data/extensions |
| extensions-reserved | valid | pass | | | | |
| full | valid | 2 doc; report: -0/+1 | V3X 10/14 | b | down.ts card() | doc differs only by regex_scripts and risuai.defaultVariables (scripts/variables in App. F forms); extra info report for inline rename |
| icon-main-kept | valid | pass | | | | |
| icon-main-rename | valid | 3 doc; report: -2/+0 | V3X 10 | a | down.ts card() | main-icon rename (R10) absent |
| icon-single-keeps-name | valid | pass | | | | |
| icon-two-variants-rename | valid | 3 doc; report: -3/+0 | V3X 10 | a | down.ts card() | main-icon rename (R10) absent |
| lang-macro-depth-prompt | valid | pass | | | | |
| lang-macro-description | valid | pass | | | | |
| lang-macro-entry-content | valid | pass | | | | |
| lang-macro-greetings | valid | pass | | | | |
| lang-macro-nested | valid | pass | | | | |
| lang-macro-not-counted | valid | 2 doc; report ok | V3X 15 | a | hasLangMacro() | counts {{lang}} in name, nickname, creator, creator_notes, tags, entry name/comment, left-out fields; also writes scripts (14) |
| language-only | valid | pass | | | | |
| license | valid | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | extra key of license kept |
| license-no-id | tolerated | 2 doc; report: -1/+0 | V3X 6 | a | down.ts card() | license with no id is written (ref drops whole); Step 15 then says 3.1 |
| license-wrong-id | tolerated | 2 doc; report: -1/+0 | V3X 6 | a | down.ts card() | as license-no-id |
| license-wrong-type | tolerated | 2 doc; report: -1/+0 | V3X 6 | a | down.ts card() | as license-no-id |
| license-wrong-url | tolerated | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | tolerant read |
| list-items | tolerated | 5 doc; report: -4/+0 | V3X 3 | a | down.ts card() | tolerant read: non-string list items copied, not skipped/blanked |
| locale-depth-prompt-wrong-type | tolerated | 1 doc; report: -1/+0 | V3X 5 | a | down.locales() | as above |
| locale-wrong-types | tolerated | 12 doc; report: -11/+0 | V3X 5 | a | down.locales() | tolerant read; locales are copied whole, not rebuilt from known fields |
| localizations | valid | 2 doc; report: -2/+0 | V3X 5 | a | down.locales() | locale appearance/voice kept in extensions.localizations; ref drops them (3.1 Localization has no place) |
| localizations-empty | valid | pass | | | | |
| localizations-wrong-types | tolerated | 2 doc; report: -2/+0 | V3X 5 | a | down.ts card() | language/localizations of wrong type copied |
| lorebook | valid | pass | | | | |
| lorebook-entries-items | tolerated | 1 doc; report: -1/+0 | V3X 11 | a | down.book() | non-object entries not skipped |
| lorebook-minimal | valid | pass | | | | |
| lorebook-wrong-fields | tolerated | 8 doc; report: -7/+0 | V3X 11 | a | down.book() | book fields of the wrong type copied |
| lorebook-wrong-type | tolerated | 1 doc; report: -1/+0 | V3X 11 | a | down.ts card() | book that is a string is copied |
| minimal | valid | pass | | | | |
| missing-required | tolerated | 13 doc; report ok | V3X 3 | a | down.ts card() | required fields absent are not defaulted (V4 doc assumed valid) |
| narration | valid | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | extra keys of narration kept (ref keeps person, tense only) |
| narration-wrong-field | tolerated | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | tolerant read |
| narration-wrong-type | tolerated | 2 doc; report: -1/+0 | V3X 6 | a | down.ts card() | tolerant read; a string narration is written and makes it 3.1 (Step 15 too) |
| no-place-appearance | valid | pass | | | | |
| no-place-characters-adult | valid | pass | | | | |
| no-place-content-warnings | valid | pass | | | | |
| no-place-picture-prompt | valid | pass | | | | |
| no-place-scripts | valid | 1 doc; report ok | V3X 14 | b | down.ts card() | scripts written as extensions.regex_scripts (App. F.3), ref drops (ST form is never written) |
| no-place-variables | valid | 1 doc; report ok | V3X 14 | b | down.ts card() | variables written as extensions.risuai.defaultVariables (App. F.2) |
| no-place-voice | valid | pass | | | | |
| no-place-wrong-types | tolerated | pass | | | | |
| nsfw-adult-appends | valid | doc ok; report: -0/+1 | V3X 9a | c | down.ts card() | doc equal; ccedit adds an info change for the appended tag (ref: not reported, Convention 6) |
| nsfw-adult-has-tag | valid | pass | | | | |
| nsfw-asset-adult-keeps | valid | 1 doc; report: -1/+0 | V3X 8 | a | down.ts card() | same |
| nsfw-asset-adult-skipped | tolerated | 2 doc; report: -2/+1 | V3X 8 | a | down.ts card() | same; also the asset missing a field is not skipped (10) |
| nsfw-general-removes | valid | 1 doc; report: -2/+0 | V3X 9a | a | down.ts card() | never removes nsfw for general/mature (info-only add path) |
| nsfw-mature-removes | valid | 1 doc; report: -1/+0 | V3X 9a | a | down.ts card() | same |
| nsfw-no-rating-keeps | valid | pass | | | | |
| nsfw-pov-order | valid | doc ok; report: -0/+1 | V3X 9 | c | down.ts card() | doc equal; info change for the added tags |
| optional-fields | valid | pass | | | | |
| placeholders | valid | pass | | | | |
| pov-append | valid | doc ok; report: -0/+1 | V3X 9b | c | down.ts card() | doc equal; info change for the added tags |
| pov-empty-genders | valid | 1 doc; report: -1/+1 | V3X 9b | a | down.ts card() | never removes a pov tag; ccedit also adds `any pov` beside a kept `female pov` |
| pov-no-genders | valid | 1 doc; report: -1/+0 | V3X 9b | a | down.ts card() | `any pov` not removed when genders is absent |
| pov-no-user-pov | valid | pass | | | | |
| pov-nonbinary | valid | 1 doc; report: -1/+0 | V3X 9b | a | down.ts card() | `male pov` not removed for genders [nonbinary] |
| pov-remove | valid | 1 doc; report: -2/+0 | V3X 9b | a | down.ts card() | unwanted pov tags not removed |
| rating-general | valid | pass | | | | |
| rating-invalid | tolerated | 2 doc; report: -1/+0 | V3X 8 | a | down.ts card() | invalid rating written (ref drops, and so stays 3.0) |
| rating-raised-absent-adult-asset | valid | 3 doc; report: -1/+0 | V3X 8 | a | down.ts card() | no highest-of-assets rating (R20); then no nsfw tag (9a) and 3.0 not 3.1 (15) |
| rating-raised-general-adult-asset | valid | 2 doc; report: -1/+0 | V3X 8 | a | down.ts card() | same; rating stays general, no nsfw tag |
| rating-raised-general-mature-asset | valid | 1 doc; report: -1/+0 | V3X 8 | a | down.ts card() | same |
| rating-raised-mature-adult-asset | valid | 2 doc; report: -1/+0 | V3X 8 | a | down.ts card() | same |
| refuse-data | tolerated | 4 doc; report ok | V3X 1 | a | v4AsV3 (no check) | never refuses; returns a V3 frame for any object |
| refuse-deep | tolerated | 4 doc; report ok | V3X 1 | a | v4AsV3 (no depth check) | no `nested deeper than 1000` refusal; clone() may recurse |
| refuse-deep-wrong-spec | tolerated | 4 doc; report ok | V3X 1 | a | v4AsV3 | as refuse-deep |
| refuse-spec | tolerated | 4 doc; report ok | V3X 1 | a | v4AsV3 | a V3 card is 'exported' into a V3 frame |
| spec-version-future | tolerated | pass | | | | |
| talkativeness-high | tolerated | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | no clamp to 0..1 (ref: changed) |
| talkativeness-low | tolerated | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | no clamp |
| talkativeness-one | valid | pass | | | | |
| talkativeness-string | tolerated | 1 doc; report: -1/+0 | V3X 6 | a | down.ts card() | string talkativeness copied (ref drops) |
| talkativeness-zero | valid | pass | | | | |
| top-level-keys | valid | doc ok; report: -2/+0 | V3X 2 | c | down.ts card() | doc equal (frame is rebuilt); the dropped /extra and /x_app are not reported |
| unknown-data-keys | valid | pass | | | | |
| user-pov-genders-not-list | tolerated | 2 doc; report: -2/+0 | V3X 6 | a | down.ts card() | tolerant read; Step 9b also (ccedit adds female pov, ref does not) |
| user-pov-wrong-fields | tolerated | 3 doc; report: -4/+1 | V3X 6 | a | down.ts card() | tolerant read; genders not filtered to female/male/nonbinary |
| user-pov-wrong-type | tolerated | 2 doc; report: -1/+0 | V3X 6 | a | down.ts card() | tolerant read; Step 15 |
| wrong-types-fields | tolerated | 11 doc; report: -10/+0 | V3X 3 | a | down.ts card() | tolerant read: wrong-type fields copied, not defaulted |

## File cases (9)

| case | result | step | class |
|---|---|---|---|
| charx-full | doc differs only through `full` (regex_scripts, defaultVariables); layout/order/indent match | V3X 14 / Files | b |
| charx-no-assets | pass |  |  |
| charx-uris | pass |  |  |
| charx-refused-card | no throw for a V3 card (writeCard has no V4 check) | V3X 1 / Files | a |
| charx-refused-path | throws WriteError(bad-path) rather than CardError; refused as expected | Files CHARX 2 | c |
| png-minimal | pass (ccv4 then ccv3 before IEND, base64 compact JSON) |  |  |
| png-full | ccv3 differs through `full` only; chunk order matches | V3X 14 | b |
| png-chunks-removed | chara/ccv3/ccv4 in tEXt/zTXt/iTXt removed; but `chara-ext-asset_` chunks stay (writeCard assumes Binaries.image was stripped by lift; spec R13 removes them) | Files PNG 2 (R13); write.ts writeCard CARD_CHUNKS | a |
| png-refused | no throw for a V3 card | V3X 1 / Files | a |

File cases: 3 pass fully (charx-no-assets, charx-uris, png-minimal); charx-refused-path refuses as expected (WriteError, not CardError); 5 differ (charx-full and png-full only through the `full` JSON case; png-chunks-removed; the two refusals of a V3 card).

## Rating rule (Step 8)

ccedit writes `extensions.rating` from the card's own `rating` only (down.ts card(): `ext[key] = data[key]` for V4_STANDARD). It never reads asset ratings, so for a card rated general/mature/none with a more adult asset the V3 card says less than the V4 reader reads (V4 §5.4, §7.8), and the `nsfw` tag is not added (9a). An asset's `rating` goes to extensions.ccedit.v4 (keep) or a loss (drop), at `/data/assets/<i>/rating`. ccedit's tag logic is also add-only (down.ts lines 192-202): `nsfw` is added for adult, never removed for general/mature; pov tags added for genders, never removed. It compares trimmed lowercase; the reference folds ASCII case only. Invalid ratings are copied. Invalid or skipped assets still count for the reference. No documented ccedit choice (golden README, BEYOND-SPEC) covers any of this, so it is class (a). The 8 affected cases: rating-raised-absent-adult-asset, rating-raised-general-adult-asset, rating-raised-general-mature-asset, rating-raised-mature-adult-asset, nsfw-asset-adult-keeps, nsfw-asset-adult-skipped, assets-dropped-keys, rating-invalid.
