import { ANIMATION_INSTANCE_SCHEMA, parseAnimationInstance } from './animation-instance.ts';
import { type AnimationInstance } from '../contracts/animation-bindings.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationEventSet } from './animation-events-parser.ts';
import { collectAnimationEvents } from './animation-events.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
const tick = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
export const ANIMATION_EVENTS_QUERY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'eventPath',
    'expectedEventHash',
    'playback',
    'fromTick',
    'toTick',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: hash,
    eventPath: {
      type: 'string',
      pattern: '^animations/events/[a-z0-9][a-z0-9_-]*\\.events\\.json$',
      maxLength: 240,
    },
    expectedEventHash: hash,
    playback: ANIMATION_INSTANCE_SCHEMA,
    fromTick: tick,
    toTick: tick,
  },
};
export function queryAnimationEvents(
  input: unknown,
  read: (path: string) => { source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    eventPath: string;
    expectedEventHash: string;
    playback: AnimationInstance;
    fromTick: number;
    toTick: number;
  };
  const file = read(args.path),
    events = read(args.eventPath);
  if (
    !file ||
    file.hash !== args.expectedSourceHash ||
    !events ||
    events.hash !== args.expectedEventHash
  )
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_EVENTS_STALE',
        path:
          !file || file.hash !== args.expectedSourceHash
            ? '/expectedSourceHash'
            : '/expectedEventHash',
        message: 'Animation source or event resource is missing or changed.',
      },
    ]);
  const source = parseAnimationSource(file.source),
    set = parseAnimationEventSet(events.source, source);
  const playback = parseAnimationInstance(
    JSON.stringify(args.playback),
    source,
  );
  return {
    sourceHash: file.hash,
    eventHash: events.hash,
    eventSetId: set.id,
    fromTick: args.fromTick,
    toTick: args.toTick,
    events: collectAnimationEvents(
      source,
      playback,
      set.markers,
      args.fromTick,
      args.toTick,
    ),
    scope:
      'Read-only continuous clip playback interval (fromTick,toTick]. Does not dispatch scripts, advance state, or write resources.',
  };
}
