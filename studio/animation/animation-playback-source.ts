import type { AnimationSource, PreparedAnimationPlaybackSource } from '../contracts/animation-source.ts';

/** Call only after full animation-source validation and immutable GPU input preparation.
 * The original source remains intact; omitted weights and vertex IDs already live in GPU inputs.
 */
export function prepareAnimationPlaybackSource(source: AnimationSource, sourceSha256: string): PreparedAnimationPlaybackSource {
  if (!/^[a-f0-9]{64}$/u.test(sourceSha256)) throw Error('ANIMATION_PLAYBACK_SOURCE_HASH_INVALID');
  return {
    format: 'prepared-animation-playback/1', sourceSchemaVersion: source.schemaVersion, sourceSha256,
    animationId: source.animationId, ticksPerSecond: source.ticksPerSecond,
    nodes: source.nodes, skeletons: source.skeletons, clips: source.clips,
    skins: source.skins.map(({ vertices: _vertices, ...binding }) => binding),
    ...(source.meshes ? { meshes: source.meshes.map(({ vertexIds: _vertexIds, ...binding }) => binding) } : {}),
  };
}
