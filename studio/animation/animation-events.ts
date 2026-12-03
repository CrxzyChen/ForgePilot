import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';

export type AnimationEventMarker = {
  id: string;
  clipId: string;
  tick: number;
  payload: Record<string, string | number | boolean | null>;
};
export type AnimationEventOccurrence = {
  eventId: string;
  instanceId: string;
  clipId: string;
  cycle: number;
  clipTick: number;
  simulationTick: number;
  payload: AnimationEventMarker['payload'];
};

/** Enumerate a continuous playback interval (fromTick, toTick]. Call separately
 * across control changes. Seek starts a new anchor and does not traverse events.
 * Marker zero fires on subsequent loop boundaries, not on initial activation. */
export function collectAnimationEvents(
  source: AnimationSource,
  state: AnimationInstance,
  markers: readonly AnimationEventMarker[],
  fromTick: number,
  toTick: number,
): AnimationEventOccurrence[] {
  if (
    !Number.isSafeInteger(fromTick) ||
    !Number.isSafeInteger(toTick) ||
    fromTick < state.anchorTick ||
    toTick < fromTick
  )
    throw new RangeError('Invalid animation event interval.');
  if (markers.length > 256)
    throw new RangeError('Animation event marker budget exceeded.');
  const ids = new Set<string>();
  for (const marker of markers) {
    const clip = source.clips.find((c) => c.id === marker.clipId);
    if (
      !/^animation-event:[a-z0-9][a-z0-9_./-]*$/.test(marker.id) ||
      marker.id.length > 160 ||
      ids.has(marker.id)
    )
      throw new RangeError('Invalid or duplicate animation event ID.');
    ids.add(marker.id);
    if (
      !clip ||
      !Number.isFinite(marker.tick) ||
      marker.tick < 0 ||
      marker.tick > clip.durationTicks
    )
      throw new RangeError('Animation event lies outside its clip.');
    if (
      !marker.payload ||
      typeof marker.payload !== 'object' ||
      Array.isArray(marker.payload) ||
      Object.keys(marker.payload).length > 32 ||
      Object.entries(marker.payload).some(
        ([key, value]) =>
          key.length > 80 ||
          !(
            value === null ||
            typeof value === 'boolean' ||
            (typeof value === 'string' && value.length <= 1024) ||
            (typeof value === 'number' && Number.isFinite(value))
          ),
      )
    )
      throw new RangeError('Invalid animation event payload.');
  }
  const clip = source.clips.find((c) => c.id === state.clipId);
  if (!clip || state.animationId !== source.animationId)
    throw new RangeError('Animation event instance source mismatch.');
  const start = animationInstancePosition(source, state, fromTick);
  const end = animationInstancePosition(source, state, toTick);
  if (start === end) return [];
  if (end < start)
    throw new RangeError(
      'Reverse animation events are not admitted by playback protocol.',
    );
  const pending: {
    marker: AnimationEventMarker;
    cycle: number;
    position: number;
  }[] = [];
  const looping = state.loop && clip.durationTicks > 0;
  for (const marker of markers.filter((m) => m.clipId === state.clipId)) {
    const first = looping
      ? Math.max(0, Math.floor((start - marker.tick) / clip.durationTicks) + 1)
      : 0;
    const last = looping
      ? Math.floor((end - marker.tick) / clip.durationTicks)
      : 0;
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last))
      throw new RangeError('Animation event cycle precision exceeded.');
    if (last - first + 1 > 4096 - pending.length)
      throw new RangeError('Animation event occurrence budget exceeded.');
    for (let cycle = first; cycle <= last; cycle++) {
      const position = marker.tick + (looping ? cycle * clip.durationTicks : 0);
      if (position > start && position <= end)
        pending.push({ marker, cycle, position });
    }
  }
  pending.sort(
    (a, b) =>
      a.position - b.position ||
      (a.marker.id < b.marker.id ? -1 : a.marker.id > b.marker.id ? 1 : 0),
  );
  return pending.map(({ marker, cycle, position }) => {
    // Find the first fixed tick crossing the marker using the same clock as pose
    // sampling; avoid a second floating-point inversion formula at boundaries.
    let low = fromTick + 1,
      high = toTick;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (animationInstancePosition(source, state, middle) >= position)
        high = middle;
      else low = middle + 1;
    }
    return {
      eventId: marker.id,
      instanceId: state.instanceId,
      clipId: state.clipId,
      cycle,
      clipTick: marker.tick,
      simulationTick: low,
      payload: { ...marker.payload },
    };
  });
}
