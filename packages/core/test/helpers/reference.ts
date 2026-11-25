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
