import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-events.schema.json' with { type: 'json' };
import { collectAnimationEvents, type AnimationEventMarker } from './animation-events.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
export const ANIMATION_EVENTS_SCHEMA = schema;
export type AnimationEventSet = {
  schemaVersion: '1.0.0';
  id: string;
  markers: AnimationEventMarker[];
};
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true }).compile<AnimationEventSet>(
  schema,
));
export function parseAnimationEventSet(
  text: string,
  source: AnimationSource,
): AnimationEventSet {
  if (new TextEncoder().encode(text).length > 256 * 1024)
    throw new RangeError('Animation event resource byte budget exceeded.');
  const value: unknown = JSON.parse(text);
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_EVENT_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid event resource.',
      })),
    );
  // Validate references, time bounds, uniqueness and scalar payloads without
  // emitting occurrences; the authored resource does not contain a playhead.
  const clip = source.clips[0];
  if (value.markers.length && !clip)
    throw new RangeError('Animation event source has no clips.');
  if (clip)
    collectAnimationEvents(
      source,
      {
        schemaVersion: '1.0.0',
        instanceId: 'animation-instance:validation',
        animationId: source.animationId,
        clipId: clip.id,
        simulationTicksPerSecond: 60,
        anchorTick: 0,
        positionTick: 0,
        speed: { numerator: 1, denominator: 1 },
        playing: false,
        loop: false,
      },
      value.markers,
      0,
      0,
    );
  return value;
}
