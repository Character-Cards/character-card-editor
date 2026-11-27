// [§ phase 18 T3] 8.3 short names of card.json and card_v3.json in fixtures/spec/write/charx-paths.json: the reference
// refuses them, ccedit does not yet. Task 3 removes this list and the `test.fails` that use it.
export const SHORT_NAMES: ReadonlySet<string> = new Set(["CARD~1.JSO", "CARD_V~1.JSO", "card_v~12.jso", "card~1"]);
