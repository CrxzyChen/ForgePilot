import {
  selectedReflectionProbes,
  validateReflectionProbeSelection,
} from '../resource-validation/native-reflection-probes.ts';
import {
  validateCameraExposureSelection,
} from '../resource-validation/native-camera-exposure.ts';
import { sceneExposureZones } from '../resource-validation/scene-exposure-zones.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { inspectGameRuntimeSelection } from '../capabilities/runtime-support.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { readNativeResourceCatalog } from '../compiler/native-resource-catalog.ts';
import { selectedNativeShape } from '../resource-validation/native-shape2d-policy.ts';
import { selectedNativeMaterial } from '../resource-validation/native-material-policy.ts';
import {
  selectedLightProbes,
  validateLightProbeSelection,
} from '../resource-validation/native-light-probes.ts';
import { parseNativeRenderSelection } from '../resource-validation/native-render-policy.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import { parseNativePrefab } from '../compiler/native-prefab-loader.ts';
import { SCENE_RESOURCE_CONTEXT_LIMITS } from '../contracts/scene-resource-context.ts';
import { SceneRuntimeSources } from './scene-runtime-sources.ts';

const MANIFEST = 'scripts/runtime.json';

/** Explicit control-plane admission of selected source values, not resource decode,
 * compilation, solver rollback or host qualification. Reads only addressed metadata;
 * candidate bytes take precedence, so a reviewed multi-file transaction validates
 * its final source rather than the files it is about to replace. No retained cache. */
export function validateNativeAuthoringSource(
  root: string,
  path: string,
  source: string,
  candidates?: ReadonlyMap<string, Buffer | null>,
  isScene = /\.(?:game|scene)\.json$/iu.test(path),
): void {
  if (
    path !== MANIFEST &&
    !isScene &&
    !path.endsWith('.prefab.json')
  )
    return;
  const read = (relative: string, limit: number): string => {
    if (candidates?.has(relative)) {
      const bytes = candidates.get(relative);
      if (!bytes || bytes.length > limit)
        throw new ProjectError(
          'NATIVE_AUTHORING_SOURCE_INVALID',
          'Missing or oversized candidate source.',
          { path: relative, limit },
        );
      return bytes.toString('utf8');
    }
    const target = resolveWorkspacePath(root, relative);
    if (!statSync(target).isFile() || statSync(target).size > limit)
      throw new ProjectError(
        'NATIVE_AUTHORING_SOURCE_INVALID',
        'Invalid or oversized addressed source.',
        { path: relative, limit },
      );
    const bytes = readFileSync(target);
    if (bytes.length > limit)
      throw new ProjectError(
        'NATIVE_AUTHORING_SOURCE_INVALID',
        'Addressed source changed size.',
        { path: relative, limit },
      );
    return bytes.toString('utf8');
  };
  let manifestPath = MANIFEST;
  let manifestSource: string;
  const catalogPath = 'scripts/scenes.json';
  if (isScene && (candidates?.has(catalogPath)
    ? candidates.get(catalogPath) !== null
    : existsSync(resolveWorkspacePath(root, catalogPath)))) {
    const sources = new SceneRuntimeSources(root, candidates, SCENE_RESOURCE_CONTEXT_LIMITS.metadataBytes);
    manifestPath = sources.owner(path)?.[0] ?? MANIFEST;
    manifestSource = sources.read(manifestPath).source;
  } else {
    manifestSource = path === MANIFEST ? source : read(MANIFEST, 1024 * 1024);
  }
  const selection = inspectGameRuntimeSelection(root, manifestSource);
  if (selection.problem)
    throw new ProjectError(
      'NATIVE_AUTHORING_SELECTION_INVALID',
      selection.problem,
      { path: manifestPath },
    );
  if (path === MANIFEST) return;
  const manifest = JSON.parse(manifestSource) as {
    version: string;
    rendering?: { version?: string; lightProbes?: unknown; localReflections?: unknown; cameraExposure?: unknown };
    resource_catalog?: unknown;
  };
  if (path.endsWith('.prefab.json')) {
    const metadata = ['game-project/5', 'game-project/6', 'game-project/7', 'game-project/8', 'game-project/9', 'game-project/10'].includes(manifest.version);
    if (!metadata && manifest.version !== 'game-project/4')
      throw new ProjectError('NATIVE_PREFAB_SEMANTICS_UNSUPPORTED', 'The selected runtime does not support prefab catalogs.');
    parseNativePrefab(source, metadata);
    return;
  }
  if (manifest.rendering?.version !== 'native-scene-render/1') return;
  const scene = JSON.parse(source) as SceneDocument;
  // Other JSON formats remain under their existing owner; do not reinterpret IR.
  if (scene.schemaVersion !== '2.0.0-alpha.1' || !Array.isArray(scene.objects))
    return;
  const materials = scene.objects.some((o) =>
    o.components.some((c) => c.type === 'render:material' || c.type === 'render:light-probes' || c.type === 'render:reflection-probes'),
  );
  const catalog = new Map(
    (materials
      ? readNativeResourceCatalog(
          manifest.resource_catalog,
          manifest.version,
          read,
        )
      : []
    ).map((r) => [r.id, r]),
  );
  validateLightProbeSelection(scene,[...catalog.values()],parseNativeRenderSelection(manifest.rendering,manifest.version));
  const rendering=parseNativeRenderSelection(manifest.rendering,manifest.version);
  validateReflectionProbeSelection(scene,[...catalog.values()],rendering);
  validateCameraExposureSelection(scene,rendering);
  sceneExposureZones(scene);
  for(const object of scene.objects) { selectedLightProbes(object,catalog); selectedReflectionProbes(object,catalog); }
  for (const object of scene.objects)
    for (const component of object.components) {
      try {
        if (component.type === 'render:shape2d') selectedNativeShape(component);
        else if (component.type === 'render:material')
          selectedNativeMaterial(component, catalog);
      } catch (error) {
        if (!(error instanceof ProjectError)) throw error;
        throw new ProjectError(error.code, error.message, {
          cause: error.details,
          path,
          objectId: object.id,
          componentId: component.id,
        });
      }
    }
}
