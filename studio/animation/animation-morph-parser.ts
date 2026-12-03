import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-morph.schema.json' with { type: 'json' };
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
export const ANIMATION_MORPH_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true }).compile<AnimationMorphSet>(
  schema,
));
export function parseAnimationMorph(
  text: string,
  source: AnimationSource,
  mesh: {
    resourceId: string;
    partId: string;
    sourceHash: string;
    vertexIds: readonly string[];
  },
) {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_MORPH', path, message },
    ]);
  };
  if (new TextEncoder().encode(text).length > 16 * 1024 * 1024)
    fail('/', 'Morph resource exceeds 16 MiB');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('/', 'Invalid JSON');
  }
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_MORPH_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid morph field',
      })),
    );
  if (value.animationId !== source.animationId)
    fail('/animationId', 'Animation source mismatch');
  if (
    value.meshResourceId !== mesh.resourceId ||
    value.meshPartId !== mesh.partId ||
    value.meshSourceHash !== mesh.sourceHash
  )
    fail('/meshSourceHash', 'Base mesh identity or revision mismatch');
  const ids = new Set<string>(),
    vertices = new Set(mesh.vertexIds),
    targets = new Set<string>(),
    pairs = new Set<string>();
  if (vertices.size !== mesh.vertexIds.length || vertices.size > 250000)
    fail('/targets', 'Invalid base mesh vertex inventory');
  const unique = (id: string, path: string) => {
    if (ids.has(id)) fail(path, 'Duplicate semantic ID');
    ids.add(id);
  };
  let deltas = 0,
    keys = 0;
  for (const [i, target] of value.targets.entries()) {
    unique(target.id, `/targets/${i}/id`);
    targets.add(target.id);
    const seen = new Set<string>();
    deltas += target.deltas.length;
    if (deltas > 1000000) fail('/targets', 'Delta budget exceeded');
    for (const [j, delta] of target.deltas.entries()) {
      if (!vertices.has(delta.vertexId) || seen.has(delta.vertexId))
        fail(
          `/targets/${i}/deltas/${j}/vertexId`,
          'Unknown or duplicate vertex',
        );
      seen.add(delta.vertexId);
    }
  }
  for (const [i, track] of value.tracks.entries()) {
    unique(track.id, `/tracks/${i}/id`);
    const clip = source.clips.find((c) => c.id === track.clipId);
    if (!clip || !targets.has(track.targetId))
      fail(`/tracks/${i}`, 'Unknown clip or target');
    const pair = JSON.stringify([track.clipId, track.targetId]);
    if (pairs.has(pair)) fail(`/tracks/${i}`, 'Duplicate clip/target channel');
    pairs.add(pair);
    let prior = -1;
    keys += track.keys.length;
    if (keys > 65536) fail('/tracks', 'Key budget exceeded');
    for (const [j, key] of track.keys.entries()) {
      const path = `/tracks/${i}/keys/${j}`;
      unique(key.id, path + '/id');
      if (key.tick <= prior || key.tick > clip!.durationTicks)
        fail(path + '/tick', 'Keys must increase within clip duration');
      prior = key.tick;
      const cubic = track.interpolation === 'CUBICSPLINE';
      if (
        cubic
          ? key.inTangent === undefined || key.outTangent === undefined
          : key.inTangent !== undefined || key.outTangent !== undefined
      )
        fail(
          path,
          'Cubic keys require both per-tick tangents; other interpolation forbids tangents',
        );
    }
  }
  return value;
}
