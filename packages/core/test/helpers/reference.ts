// The character-card-specs reference library, vendored as a test-only build (phase 11 §2). Imported by relative path
// from tests only: it is not a workspace package and is not bundled. tools/vendor-specs.mjs copies it.
export {
  accepts, detect, read, toV3, toV4, validate as refValidate, writeCharx as refWriteCharx, writeJson as refWriteJson, writePng as refWritePng,
} from "../../../../vendor/character-card-specs/core/dist/index.js";
export type { Converted, DetectResult, Loss, ReadResult } from "../../../../vendor/character-card-specs/core/dist/index.js";
export * as apps from "../../../../vendor/character-card-specs/app-readers/dist/index.js";
export type { AppFormat, AppResult } from "../../../../vendor/character-card-specs/app-readers/dist/index.js";
// The reference V3 export (references/v3-export.md). Its build imports the core by its package name
// "character-card-specs", which vitest.config.ts and tsconfig.test.json point at the vendored core above.
export { exportV3, writeCharxWithV3, writePngWithV3 } from "../../../../vendor/character-card-specs/v3-export/dist/index.js";
export { CardError } from "../../../../vendor/character-card-specs/core/dist/index.js";
// Phase 17 Task 1: the reference's length caps and code-point order, which its index does not export.
export { MAX_NON_FINITE_CHARS as REF_MAX_NON_FINITE_CHARS, TOO_MANY_NON_FINITE as REF_TOO_MANY_NON_FINITE } from "../../../../vendor/character-card-specs/core/dist/json.js";
export { compareCodePoints as refCompareCodePoints } from "../../../../vendor/character-card-specs/core/dist/losses.js";
// Phase 18 Task 1: the reference's archive reader and PNG chunk reader and writer, which its index does not export.
export { readCharx as refReadCharx } from "../../../../vendor/character-card-specs/core/dist/charx.js";
export { readChunks as refReadChunks, writePngWithText as refWritePngWithText } from "../../../../vendor/character-card-specs/core/dist/png.js";

// Picture prompts (specs 10ce81a): the reference's choice, for the differential test of src/pictures.ts.
export { choosePicturePrompt as refChoosePicturePrompt } from "../../../../vendor/character-card-specs/core/dist/pictures.js";
