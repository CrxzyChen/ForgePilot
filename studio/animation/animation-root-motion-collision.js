import { sweepRootMotionBox } from './animation-root-motion-sweep.js';
/** Uses the host physics convention: world-axis boxes, scaled size, world-space offset.
 * Obstacles are sampled at their current authoritative transforms. */
export function constrainRootMotionTranslation(object, objects, requested) {
  const get = (o, type) =>
    o.components.find((c) => c.enabled !== false && c.type === type);
  const collider = get(object, 'physics:collider3d');
  if (!collider) return { position: [...requested], hits: [] };
  if (get(object, 'physics:rigidbody3d')?.data.bodyType !== 'kinematic')
    throw Error('ROOT_MOTION_REQUIRES_KINEMATIC');
  const box = (o, c) => {
    const transform = get(o, 'core:transform3d')?.data;
    if (!transform) throw Error('ROOT_MOTION_COLLIDER_TRANSFORM');
    const axes = ['x', 'y', 'z'];
    return {
      id: c.id,
      center: axes.map(
        (a) =>
          Number(transform.position?.[a] ?? 0) +
          Number(c.data.offset?.[a] ?? 0),
      ),
      half: axes.map(
        (a) =>
          Math.abs(
            Number(c.data.size?.[a] ?? 1) * Number(transform.scale?.[a] ?? 1),
          ) / 2,
      ),
    };
  };
  const moving = box(object, collider);
  const offset = ['x', 'y', 'z'].map((a) =>
    Number(collider.data.offset?.[a] ?? 0),
  );
  const obstacles = [];
  if (collider.data.isTrigger !== true)
    for (const other of objects) {
      if (other.id === object.id || other.enabled === false) continue;
      const c = get(other, 'physics:collider3d');
      if (c && c.data.isTrigger !== true) obstacles.push(box(other, c));
    }
  const result = sweepRootMotionBox(
    moving.center,
    moving.half,
    requested.map((v, i) => v + offset[i] - moving.center[i]),
    obstacles,
  );
  return {
    position: result.position.map((v, i) => v - offset[i]),
    hits: result.hits,
  };
}
