<!-- sections: ../../../specs/v4/SPEC.md -->

Version 3.1's keys hold `null` values: `license.url`, `depth_prompt.prompt` and `.role`, `narration.tense`,
`user_pov.genders`, and a locale's `nickname` and second alternate greeting. The 3.1 schema allows no `null` there,
so the input fails it on purpose: §13.3 says how a converter reads them.
