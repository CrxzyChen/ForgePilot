import { animationSkinPalette } from './animation-skinning.ts';
import { AnimationSourceError, type AnimationSource, type AnimationPose } from '../contracts/animation-source.ts';

export type AnimationRenderVertex = {
  vertexId: string;
  position: number[];
  normal: number[];
  tangent: number[];
  outlineNormal: number[];
  uv: number[];
};

/** Internal derived little-endian buffers. Never persist or expose renderer slots as authoring IDs. */
export function animationGpuPacket(
  source: AnimationSource,
  skinId: string,
  vertices: readonly AnimationRenderVertex[],
  poses?: ReadonlyMap<string, AnimationPose>,
) {
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_GPU_PACKET', path, message },
    ]);
  };
  const skin = source.skins.find((skin) => skin.id === skinId);
  if (!skin || !vertices.length || vertices.length > 1_000_000)
    return fail('/vertices', 'Missing skin or invalid vertex budget.');
  const matrices = animationSkinPalette(source, skinId, poses);
  const boneIds = [...matrices.keys()].sort();
  if (!boneIds.length || boneIds.length > 16384)
    return fail('/palette', 'Invalid palette budget.');
  const slots = new Map(boneIds.map((id, index) => [id, index]));
  const weights = new Map(
    skin.vertices.map((vertex) => [vertex.vertexId, vertex.influences]),
  );
  const vertexBytes = new Uint8Array(vertices.length * 128),
    nativeBytes = new Uint8Array(vertices.length * 60),
    paletteBytes = new Uint8Array(boneIds.length * 64);
  const view = new DataView(vertexBytes.buffer),
    native = new DataView(nativeBytes.buffer),
    palette = new DataView(paletteBytes.buffer);
  const float = (target: DataView, offset: number, value: number) => {
    if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)))
      fail('/float', 'Value cannot be represented as finite f32.');
    target.setFloat32(offset, value, true);
  };
  const tuple = (value: number[], length: number, path: string) => {
    if (value.length !== length || value.some((x) => !Number.isFinite(x)))
      fail(path, 'Invalid vertex tuple.');
  };
  for (const [index, id] of boneIds.entries())
    matrices
      .get(id)!
      .forEach((value, component) =>
        float(palette, index * 64 + component * 4, value),
      );
  for (const [index, vertex] of vertices.entries()) {
    for (const [value, length] of [
      [vertex.position, 3],
      [vertex.normal, 3],
      [vertex.outlineNormal, 3],
      [vertex.tangent, 4],
      [vertex.uv, 2],
    ] as const)
      tuple(value, length, `/vertices/${index}`);
    const dot = (a: number[], b: number[]) =>
      a.slice(0, 3).reduce((sum, x, i) => sum + x * b[i], 0);
    if (
      [vertex.normal, vertex.outlineNormal, vertex.tangent].some(
        (v) => Math.abs(dot(v, v) - 1) > 1e-4,
      ) ||
      Math.abs(dot(vertex.normal, vertex.tangent)) > 1e-4 ||
      Math.abs(vertex.tangent[3]) !== 1
    )
      fail(`/vertices/${index}`, 'Invalid unit tangent frame.');
    const influences = weights.get(vertex.vertexId);
    if (!influences?.length || influences.length > 8)
      return fail(
        `/vertices/${vertex.vertexId}`,
        'Missing or oversized semantic influences.',
      );
    const sorted = [...influences].sort((a, b) =>
      a.boneId < b.boneId ? -1 : a.boneId > b.boneId ? 1 : 0,
    );
    const total = sorted.reduce((sum, item) => sum + item.weight, 0);
    if (!Number.isFinite(total) || Math.abs(total - 1) > 1e-5)
      fail('/weights', 'Weights must be normalized.');
    const fields = [
      ...vertex.position,
      1,
      ...vertex.normal,
      0,
      ...vertex.tangent,
      ...vertex.outlineNormal,
      0,
    ];
    fields.forEach((value, component) =>
      float(view, index * 128 + component * 4, value),
    );
    [
      ...vertex.position,
      ...vertex.normal,
      ...vertex.uv,
      ...vertex.outlineNormal,
      ...vertex.tangent,
    ].forEach((value, component) =>
      float(native, index * 60 + component * 4, value),
    );
    sorted.forEach((influence, slot) => {
      const joint = slots.get(influence.boneId);
      if (
        joint === undefined ||
        !Number.isFinite(influence.weight) ||
        influence.weight < 0
      )
        return fail('/weights', 'Invalid bone reference or weight.');
      const base = index * 128 + (slot < 4 ? 64 : 96),
        component = slot % 4;
      view.setUint32(base + component * 4, joint, true);
      float(view, base + 16 + component * 4, influence.weight);
    });
  }
  return {
    vertexBytes,
    nativeBytes,
    paletteBytes,
    vertexCount: vertices.length,
    boneIds,
  };
}
