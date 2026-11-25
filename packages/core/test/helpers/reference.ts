// The character-card-specs reference library, vendored as a test-only build (phase 11 §2). Imported by relative path
// from tests only: it is not a workspace package and is not bundled. tools/vendor-specs.mjs copies it.
export {
  accepts, detect, read, toV3, toV4, validate as refValidate, writeCharx as refWriteCharx, writeJson as refWriteJson, writePng as refWritePng,
} from "../../../../vendor/character-card-specs/core/dist/index.js";
export type { Converted, DetectResult, Loss, ReadResult } from "../../../../vendor/character-card-specs/core/dist/index.js";
export * as apps from "../../../../vendor/character-card-specs/app-readers/dist/index.js";
export type { AppFormat, AppResult } from "../../../../vendor/character-card-specs/app-readers/dist/index.js";
