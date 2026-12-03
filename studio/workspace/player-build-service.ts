import { compileNativePlayerPackage } from "../compiler/native-player-package.ts";
import { validatePlayerPresentation } from "../presentation/player-preflight.ts";
import type { NativeUiCompilerBackendV2 } from "../compiler/native-ui-backend-v2.ts";

type Arguments = Parameters<typeof compileNativePlayerPackage>;
export function prepareNativePlayerPackage(
  root: Arguments[0],
  project: Arguments[1],
  entryScene: Arguments[2],
  engineVersion: Arguments[3],
) {
  return createNativePlayerPackagePreparer()(
    root,
    project,
    entryScene,
    engineVersion,
  );
}

/** Install trusted resource paths once; the project-facing call stays four-argument. */
export function createNativePlayerPackagePreparer(
  backend?: NativeUiCompilerBackendV2,
  allowCatalogEntry = false,
) {
  const installed = backend ? Object.freeze({ ...backend }) : undefined;
  return (
    root: Arguments[0],
    project: Arguments[1],
    entryScene: Arguments[2],
    engineVersion: Arguments[3],
  ) =>
    compileNativePlayerPackage(
      root,
      project,
      entryScene,
      engineVersion,
      validatePlayerPresentation,
      installed,
      allowCatalogEntry,
    );
}

/** Preview may stage a larger admitted resource catalog. Diagnostic sessions
 * and supplemental files (font and animation closure) keep their prior bound. */
export function fitsPlayerStaging(bytes: number, supplementalBytes: number, catalogSourceBytes?: number) {
  const ordinaryLimit = 512 * 1024 * 1024;
  return supplementalBytes <= ordinaryLimit && bytes <= Math.max(ordinaryLimit, catalogSourceBytes ?? 0);
}
