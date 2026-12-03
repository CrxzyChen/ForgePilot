/** Deterministic translation sweep for axis-aligned boxes. Semantic obstacle IDs
 * break simultaneous-contact ties. Sensors/filtering are resolved by the caller.
 * No clock, renderer, random source, or engine handles are used here. */
export function sweepRootMotionBox(center, half, displacement, obstacles) {
  const vector = (v) =>
    Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (
    !vector(center) ||
    !vector(half) ||
    half.some((v) => v <= 0) ||
    !vector(displacement) ||
    !Array.isArray(obstacles) ||
    obstacles.length > 1024
  )
    throw new RangeError('ROOT_MOTION_SWEEP_INPUT');
  const ids = new Set();
  for (const box of obstacles) {
    if (
      typeof box.id !== 'string' ||
      box.id.length < 1 ||
      box.id.length > 240 ||
      ids.has(box.id) ||
      !vector(box.center) ||
      !vector(box.half) ||
      box.half.some((v) => v <= 0)
    )
      throw new RangeError('ROOT_MOTION_SWEEP_OBSTACLE');
    ids.add(box.id);
  }
  const boxes = [...obstacles].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const position = [...center],
    remaining = [...displacement],
    hits = [];
  for (const box of boxes)
    if (
      position.every(
        (v, i) =>
          v > box.center[i] - (half[i] + box.half[i]) &&
          v < box.center[i] + (half[i] + box.half[i]),
      )
    )
      throw new RangeError('ROOT_MOTION_SWEEP_INITIAL_OVERLAP');
  // Each contact removes one axis from the remaining displacement.
  for (let iteration = 0; iteration < 3; iteration++) {
    let nearest = null;
    for (const box of boxes) {
      let entry = -Infinity,
        exit = Infinity,
        axis = -1,
        sign = 0,
        miss = false;
      for (let i = 0; i < 3; i++) {
        const radius = half[i] + box.half[i],
          min = box.center[i] - radius,
          max = box.center[i] + radius;
        if (!Number.isFinite(min) || !Number.isFinite(max))
          throw new RangeError('ROOT_MOTION_SWEEP_PRECISION');
        if (remaining[i] === 0) {
          if (position[i] <= min || position[i] >= max) {
            miss = true;
            break;
          }
          continue;
        }
        const a = (min - position[i]) / remaining[i],
          b = (max - position[i]) / remaining[i];
        const near = Math.min(a, b),
          far = Math.max(a, b);
        if (near > entry) {
          entry = near;
          axis = i;
          sign = remaining[i] > 0 ? -1 : 1;
        }
        exit = Math.min(exit, far);
      }
      if (
        miss ||
        entry < 0 ||
        entry > 1 ||
        entry > exit ||
        exit < 0 ||
        axis < 0
      )
        continue;
      if (!nearest || entry < nearest.time)
        nearest = {
          id: box.id,
          time: entry,
          axis,
          sign,
          boundary: box.center[axis] + sign * (half[axis] + box.half[axis]),
        };
    }
    if (!nearest) {
      for (let i = 0; i < 3; i++) {
        position[i] += remaining[i];
        remaining[i] = 0;
      }
      break;
    }
    for (let i = 0; i < 3; i++) {
      position[i] += remaining[i] * nearest.time;
      remaining[i] *= 1 - nearest.time;
    }
    position[nearest.axis] = nearest.boundary;
    remaining[nearest.axis] = 0;
    const normal = [0, 0, 0];
    normal[nearest.axis] = nearest.sign;
    hits.push({ colliderId: nearest.id, normal });
  }
  if (!position.every(Number.isFinite))
    throw new RangeError('ROOT_MOTION_SWEEP_PRECISION');
  return {
    position,
    displacement: position.map((v, i) => v - center[i]),
    hits,
  };
}
