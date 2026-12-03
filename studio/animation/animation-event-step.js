/** QuickJS runtime event sampling for admitted source metadata and marker sets. */
export function stepAnimationEvents(resource, state, from, to) {
  if (
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < state.anchorTick ||
    to < from
  )
    throw Error('ANIMATION_EVENT_INTERVAL');
  const clip = resource.clips.find((c) => c.id === state.clipId);
  if (!clip || resource.animationId !== state.animationId)
    throw Error('ANIMATION_EVENT_CLIP');
  const position = (tick) => {
    if (!state.playing || state.speed.numerator === 0)
      return state.positionTick;
    const numerator =
      (tick - state.anchorTick) *
      resource.ticksPerSecond *
      state.speed.numerator;
    if (!Number.isSafeInteger(numerator))
      throw Error('ANIMATION_EVENT_PRECISION');
    const value =
      state.positionTick +
      numerator / (state.simulationTicksPerSecond * state.speed.denominator);
    if (!Number.isFinite(value) || value > Number.MAX_SAFE_INTEGER)
      throw Error('ANIMATION_EVENT_PRECISION');
    return value;
  };
  const start = position(from),
    end = position(to),
    pending = [];
  if (start === end) return [];
  const looping = state.loop && clip.durationTicks > 0;
  for (const marker of resource.definition.markers.filter(
    (m) => m.clipId === state.clipId,
  )) {
    const first = looping
      ? Math.max(0, Math.floor((start - marker.tick) / clip.durationTicks) + 1)
      : 0;
    const last = looping
      ? Math.floor((end - marker.tick) / clip.durationTicks)
      : 0;
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last))
      throw Error('ANIMATION_EVENT_PRECISION');
    if (last - first + 1 > 4096 - pending.length)
      throw Error('ANIMATION_EVENT_BUDGET');
    for (let cycle = first; cycle <= last; cycle++) {
      const at = marker.tick + (looping ? cycle * clip.durationTicks : 0);
      if (at > start && at <= end) pending.push({ marker, cycle, at });
    }
  }
  pending.sort(
    (a, b) =>
      a.at - b.at ||
      (a.marker.id < b.marker.id ? -1 : a.marker.id > b.marker.id ? 1 : 0),
  );
  return pending.map(({ marker, cycle, at }) => {
    let low = from + 1,
      high = to;
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      if (position(mid) >= at) high = mid;
      else low = mid + 1;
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
