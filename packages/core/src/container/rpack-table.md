# rpack-table.json: origin and licence

`rpack-table.json` is the byte table of RPack, the byte substitution RisuAI uses in its module files (`.risum`):
`{"encode": [256], "decode": [256]}`, each list a permutation of 0–255 and the other's inverse.

- **Origin.** Copied byte for byte from the chatbot project's `companion/risu/rpack_table.json`
  (SHA-256 `95420315f65716b6d59ae94feede15776a6a57ac726507598f434635cc263c9c`). That table was derived clean-room on
  2026-10-29 by an agent that never saw RisuAI's source code, its `rpack` map or its JavaScript: it ran the RisuAI app
  as an ordinary user, exported modules holding known bytes and read the table off the exports. The record of that
  work (provenance statement, derivation script, inputs, exports and checksums) is chatbot's
  `docs/reports/2026-10-29-rpack-cleanroom/`.
- **Licence.** The chatbot project's owner releases this one data file into ccedit under GPL-3.0-or-later (decision
  of 2026-11-23, phase 7 spec §1). The rest of chatbot stays proprietary; nothing else was taken from it.
- **Not RisuAI's.** This is not RisuAI's own map, and no RisuAI code is used. Don't replace it with RisuAI's file.
- **Don't edit it.** `rpack.ts` checks on first use that the two lists are inverse permutations; the tests pin the
  SHA-256 above.
