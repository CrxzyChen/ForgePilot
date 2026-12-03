const resolution = 96;

/** Compare orthographic coverage from eight azimuths, using one frame for both meshes. */
export function silhouetteReference(
  positions: Float32Array,
  original: Uint32Array,
) {
  const masks: { plane: Float32Array; reference: Uint8Array }[] = [];
  for (let i = 0; i < 8; i++) {
    const yaw = (i * Math.PI) / 4,
      x = Math.cos(yaw),
      z = Math.sin(yaw);
    const plane = new Float32Array((positions.length / 3) * 2);
    let left = Infinity,
      right = -Infinity,
      bottom = Infinity,
      top = -Infinity;
    for (let v = 0; v < positions.length / 3; v++) {
      const px = positions[v * 3]!,
        py = positions[v * 3 + 1]!,
        pz = positions[v * 3 + 2]!;
      const u = px * x - pz * z,
        w = py * 0.9915 + 0.13 * (px * z + pz * x);
      plane[v * 2] = u;
      plane[v * 2 + 1] = w;
      left = Math.min(left, u);
      right = Math.max(right, u);
      bottom = Math.min(bottom, w);
      top = Math.max(top, w);
    }
    const scale = (resolution - 4) / Math.max(1e-8, right - left, top - bottom);
    for (let v = 0; v < plane.length; v += 2) {
      plane[v] = (plane[v]! - (left + right) * 0.5) * scale + resolution * 0.5;
      plane[v + 1] =
        (plane[v + 1]! - (bottom + top) * 0.5) * scale + resolution * 0.5;
    }
    masks.push({ plane, reference: rasterize(plane, original) });
  }
  return (indices: Uint32Array, minimum: number) => {
    let worst = 1;
    for (const { plane, reference } of masks) {
      const reduced = rasterize(plane, indices);
      let intersection = 0,
        union = 0;
      for (let i = 0; i < reference.length; i++) {
        intersection += reference[i]! & reduced[i]!;
        union += reference[i]! | reduced[i]!;
      }
      worst = Math.min(worst, union ? intersection / union : 1);
      if (worst < minimum) break;
    }
    return worst;
  };
}

function rasterize(xy: Float32Array, indices: Uint32Array) {
  const mask = new Uint8Array(resolution * resolution);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 2 * indices[i]!,
      b = 2 * indices[i + 1]!,
      c = 2 * indices[i + 2]!;
    const ax = xy[a]!,
      ay = xy[a + 1]!,
      bx = xy[b]!,
      by = xy[b + 1]!,
      cx = xy[c]!,
      cy = xy[c + 1]!;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-8) continue;
    const sign = Math.sign(area);
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
      right = Math.min(resolution - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const bottom = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
      top = Math.min(resolution - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    for (let y = bottom; y <= top; y++)
      for (let x = left; x <= right; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        if (
          sign * ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) >= 0 &&
          sign * ((cx - bx) * (py - by) - (cy - by) * (px - bx)) >= 0 &&
          sign * ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) >= 0
        )
          mask[y * resolution + x] = 1;
      }
  }
  return mask;
}
