import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest } from './architecture-inventory.ts';

const neutralBudget = {
  version: 'resource-budget/1', projectScale: 'small', targetDevice: 'integrated',
  limits: { animationSourceResidentBytes: 67108864, animationModelResidentBytes: 67108864,
    animationDecodedResidentBytes: 134217728, gpuResidentBytes: 805306368 },
};

/** Original snapshot assertions still compare every historical field. Additions
 * are independently exact, including the real authored scene's content hash. */
export function previousCompilerDefinition(actual: any, root: string, scenePath: string) {
  const result = structuredClone(actual);
  assert.deepEqual(result.resourceBudget, neutralBudget);
  assert.deepEqual(result.sceneSource, {
    format: 'native-scene-source/1', sceneId: result.scene.id, path: scenePath,
    sourceSha256: digest(readFileSync(join(root, scenePath))),
  });
  delete result.resourceBudget; delete result.sceneSource;
  return result;
}

export function previousPlayerPackage(actual: any, root: string, sceneId: string, scenePath: string) {
  const result = structuredClone(actual);
  assert.equal(result.payload.schemaVersion, '3.1.0');
  assert.deepEqual(result.payload.runtime.resourceBudget, neutralBudget);
  assert.deepEqual(result.payload.runtime.native.source_index, {
    format: 'native-scene-source-index/1', entries: [{ selection: null, sceneId, path: scenePath,
      sourceSha256: digest(readFileSync(join(root, scenePath))) }],
  });
  delete result.payload.runtime.resourceBudget; delete result.payload.runtime.native.source_index;
  result.payload.schemaVersion = '3.0.0';
  return result;
}

/** This neutral fixture selects no streaming. The native owner's diagnostic
 * must therefore be exactly empty; nonempty state must never be normalized out. */
export function neutralGameplayProjection(payload: any) {
  const result = structuredClone(payload);
  assert.deepEqual(result.streaming, {
    version: 'native-static-stream-observation/1',
    scope: 'static-visual-resources only; authoritative activity and physics residency have independent owners',
    residentCells: [], residentMembers: 0, entered: 0, left: 0, members: 0, metadataBytes: 0,
  });
  delete result.streaming;
  return result;
}
