# v31-nulls-in-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

`null` inside version 3.1's keys (§13.3). The input fails the 3.1 schema on purpose; `input-tolerated.md` says why.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3 / §13.3: each key moves to its V4 field and is read as that field is, so every `null` inside it is
   read as absent (§2.3):
   - `license.url: null` is dropped: `license` is `{"id": "CC-BY-4.0"}`;
   - `depth_prompt.prompt: null` is dropped, and `prompt`, which V4 requires, gets its default `""`;
     `depth_prompt.role: null` is dropped and stays absent; `depth` 3 is kept;
   - `narration.tense: null` and `user_pov.genders: null` are dropped;
   - the `fr` locale's `nickname: null` is dropped, and the `null` item of its `alternate_greetings`, which follows
     the base greetings by index, becomes `""`.
3. `extensions.myapp.flag: null` stays: §2.3 doesn't reach inside `extensions`, and `myapp` is not a 3.1 key.

Lossless: a `null` is read as absent, so nothing is lost.
