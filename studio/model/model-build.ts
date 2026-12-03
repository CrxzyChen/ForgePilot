import type { ModelGeometryResult } from '../contracts/model-geometry.ts';
import { createHash } from 'node:crypto';
import { buildModelGeometry } from './model-geometry.ts';
import { MODEL_GENERATOR_VERSION } from './model-types.ts';
import { prepareNormalMappedGeometry } from './model-normal-preparation.ts';
import { MODEL_TANGENT_ADAPTER } from './model-tangent-frame.ts';

export const MODEL_ADAPTER_TUPLE = Object.freeze({
  generator: MODEL_GENERATOR_VERSION,
  adapter: 'forgepilot-static-ts/1',
  scalarFormat: 'ieee754-f64',
  runtime: process.version,
  platform: process.platform,
  architecture: process.arch,
});
export function modelSourceHash(source: string): string {
  return createHash('sha256').update(source, 'utf8').digest('hex');
}
/** Shared by build output and staleness checks; inspect resolved material slots. */
export function modelAdapterTuple(generator: string, normalMapped: boolean) {
  return {
    ...MODEL_ADAPTER_TUPLE,
    generator,
    adapter:
      generator === 'forgepilot-static-3'
        ? `forgepilot-static-ts/3${normalMapped ? `+${MODEL_TANGENT_ADAPTER}` : ''}`
        : generator === 'forgepilot-static-2'
        ? `forgepilot-static-ts/2${normalMapped ? `+${MODEL_TANGENT_ADAPTER}` : ''}`
        : MODEL_ADAPTER_TUPLE.adapter,
  };
}
export interface ModelBuildArtifact {
  schemaVersion: '1.0.0';
  modelId: string;
  sourceHash: string;
  artifactHash: string;
  adapterTuple: Omit<typeof MODEL_ADAPTER_TUPLE, 'generator' | 'adapter'> & {
    generator: string;
    adapter: string;
  };
  geometry: ModelGeometryResult;
  partCount: number;
  triangleCount: number;
  materialCount: number;
}

/** No writes or publication; failure leaves the caller's previous artifact intact. */
export function buildModelArtifact(
  source: string,
  options: Parameters<typeof buildModelGeometry>[1] = {},
): ModelBuildArtifact {
  const rawGeometry = buildModelGeometry(source, options);
  const prepared = rawGeometry.materials.some(
    (material) => material.normalTexture,
  )
    ? prepareNormalMappedGeometry(rawGeometry)
    : null;
  const geometry = prepared?.geometry ?? rawGeometry;
  const adapterTuple = modelAdapterTuple(
    geometry.generatorVersion,
    prepared !== null,
  );
  const artifactHash = modelSourceHash(
    JSON.stringify({ adapterTuple, geometry }),
  );
  return {
    schemaVersion: '1.0.0',
    modelId: geometry.modelId,
    sourceHash: modelSourceHash(source),
    artifactHash,
    adapterTuple,
    geometry,
    partCount: geometry.meshes.length,
    triangleCount: geometry.triangleCount,
    materialCount: geometry.materials.length,
  };
}
