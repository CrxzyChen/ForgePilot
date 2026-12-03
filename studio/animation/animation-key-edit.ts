import type { JsonSchemaDocument } from '../contracts/commands/json.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationKey, AnimationSource, AnimationTrack } from '../contracts/animation-source.ts';
const id = { type: 'string', minLength: 1, maxLength: 160 };
const vector = {
  type: 'array',
  minItems: 3,
  maxItems: 4,
  items: { type: 'number' },
};
const key = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'tick', 'value'],
  properties: {
    id,
    tick: { type: 'number', minimum: 0, maximum: 1000000000 },
    value: vector,
    inTangent: vector,
    outTangent: vector,
  },
};
const operation = (properties: Record<string, JsonSchemaDocument>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const ANIMATION_KEY_EDIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['path', 'expectedSourceHash', 'clipId', 'trackId', 'edit'],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    clipId: id,
    trackId: id,
    edit: {
      oneOf: [
        operation({ kind: { const: 'key.upsert' }, key }),
        operation({ kind: { const: 'key.remove' }, keyId: id }),
        operation({
          kind: { const: 'track.interpolation' },
          interpolation: { enum: ['STEP', 'LINEAR', 'CUBICSPLINE'] },
        }),
      ],
    },
  },
};
export type AnimationKeyEdit =
  | { kind: 'key.upsert'; key: AnimationKey }
  | { kind: 'key.remove'; keyId: string }
  | {
      kind: 'track.interpolation';
      interpolation: AnimationTrack['interpolation'];
    };
/** Pure semantic edit. Callers preview and transact the returned validated source. */
export function editAnimationKeys(
  source: AnimationSource,
  clipId: string,
  trackId: string,
  edit: AnimationKeyEdit,
): AnimationSource {
  const candidate = structuredClone(source);
  const clip = candidate.clips.find((c) => c.id === clipId);
  const track = clip?.tracks.find((t) => t.id === trackId);
  if (!track) throw new Error('ANIMATION_EDIT_TARGET: clip or track not found');
  if (edit.kind === 'key.upsert') {
    const index = track.keys.findIndex((k) => k.id === edit.key.id);
    if (index < 0) track.keys.push(structuredClone(edit.key));
    else track.keys[index] = structuredClone(edit.key);
    track.keys.sort((a, b) => a.tick - b.tick);
  } else if (edit.kind === 'key.remove') {
    const index = track.keys.findIndex((k) => k.id === edit.keyId);
    if (index < 0) throw new Error('ANIMATION_EDIT_TARGET: key not found');
    track.keys.splice(index, 1);
  } else {
    track.interpolation = edit.interpolation;
    for (const key of track.keys) {
      if (edit.interpolation === 'CUBICSPLINE') {
        // Existing cubic handles are preserved. New cubic handles are explicit zero slopes.
        key.inTangent ??= key.value.map(() => 0) as AnimationKey['value'];
        key.outTangent ??= key.value.map(() => 0) as AnimationKey['value'];
      } else {
        delete key.inTangent;
        delete key.outTangent;
      }
    }
  }
  return parseAnimationSource(JSON.stringify(candidate));
}
