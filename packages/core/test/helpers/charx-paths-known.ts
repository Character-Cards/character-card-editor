// The paths of fixtures/spec/write/charx-paths.json that ccedit's asset path rule does not refuse yet (phase 16 Task 0,
// character-card-specs 6db1481; [§ phase 16 T1], CHOICES.md "CHARX, asset paths": the reserved device names CONIN$ and
// CONOUT$, and the characters Windows can't put in a name). Task 1 removes them. Each is a `test.fails` on that one
// path, so the rest of the table stays checked and an entry that starts to pass fails.
export const KNOWN_UNREFUSED_PATHS = new Set<string>(["CONIN$", "conout$.txt", "a/CONIN$.png", "a<b.png", "a>b.png", 'a"b.png', "a|b.png", "a?.png", "*.png"]);
