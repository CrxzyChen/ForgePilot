import { parseAnimationSocketSet } from './animation-socket-parser.ts';
import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { animationQueries } from '../commands/domains/animation-queries.ts';
import { sampleAnimationSocketCommand } from './animation-socket-command.ts';
import { animationPoseMatrix } from '../engine-math/animation-math.ts';
import { resolveAnimationSocketAttachments, type AnimationSocketAttachment, type AnimationSocketOwner } from './animation-socket-follow.ts';

export type ProjectSocketAttachment = AnimationSocketAttachment & {
  ownerComponentId: string;
  socketPath: string;
  sourceHash: string;
  socketHash: string;
};
/** Project host stage after fixed-tick animation evaluation, before drawing.
 * The caller provides bounded, project-contained reads. No source scene writes.
 * Scene component admission and automatic runtime dispatch are separate. */
export function projectSocketSnapshot(
  snapshot: RuntimeRenderSnapshot,
  attachments: readonly ProjectSocketAttachment[],
  read: (path: string) => { path: string; source: string; hash: string } | null,
): RuntimeRenderSnapshot {
  if (attachments.length > 256)
    throw new RangeError('Socket snapshot attachment budget.');
  const objects = new Map(
    snapshot.payload.drawables
      .filter((d) => d.transform3d)
      .map((d) => [d.objectId as string, d]),
  );
  const owners = new Map<string, AnimationSocketOwner>(),
    ownerKeys = new Map<string, string>();
  for (const attachment of attachments) {
    const matches = snapshot.payload.drawables.filter(
      (d) =>
        d.objectId === attachment.ownerObjectId &&
        d.id === attachment.ownerComponentId,
    );
    const owner = matches[0],
      target = objects.get(attachment.objectId);
    if (
      matches.length !== 1 ||
      !owner.animation ||
      !owner.asset ||
      !target ||
      target.primitive !== 'mesh3d'
    )
      throw new RangeError('Socket owner or mesh follower is unresolved.');
    if (
      snapshot.payload.drawables.filter(
        (d) => d.objectId === attachment.ownerObjectId && d.transform3d,
      ).length !== 1 ||
      snapshot.payload.drawables.filter(
        (d) => d.objectId === attachment.objectId && d.transform3d,
      ).length !== 1
    )
      throw new RangeError('Socket object has ambiguous mesh transforms.');
    const binding =
      owner.animation.schemaVersion === '1.2.0'
        ? parseAnimationLayerBinding(owner.animation)
        : parseAnimationSceneBinding(owner.animation);
    if (!binding)
      throw new RangeError('Socket owner has no animation binding.');
    const key = JSON.stringify([
      attachment.ownerComponentId,
      attachment.socketPath,
      attachment.sourceHash,
      attachment.socketHash,
    ]);
    if (
      ownerKeys.has(attachment.ownerObjectId) &&
      ownerKeys.get(attachment.ownerObjectId) !== key
    )
      throw new RangeError('Conflicting socket resources for one owner.');
    if (owners.has(attachment.ownerObjectId)) continue;
    const file = read(binding.sourcePath);
    if (!file || file.hash !== attachment.sourceHash)
      throw new RangeError('Socket owner source changed.');
    const source = parseAnimationSource(file.source),
      skin = source.skins.find((s) => s.id === binding.skinId);
    if (!skin || skin.meshResourceId !== owner.asset.id)
      throw new RangeError('Socket skin does not match owner mesh.');
    const result = animationQueries.execute(
      'animation.sockets.sample',
      {
        path: binding.sourcePath,
        expectedSourceHash: attachment.sourceHash,
        socketPath: attachment.socketPath,
        expectedSocketHash: attachment.socketHash,
        simulationTick: snapshot.tick,
        ...(owner.rootMotion ? { rootMotion: owner.rootMotion } : {}),
        ...(owner.constraints ? { constraints: owner.constraints } : {}),
        ...(binding.schemaVersion === '1.4.0'
          ? { retarget: binding }
          : binding.schemaVersion === '1.2.0'
            ? { layerStack: binding.layerStack }
            : binding.machine
              ? { machine: binding.machine }
              : { playback: binding.state }),
      },
      { read: read },
    ) as ReturnType<typeof sampleAnimationSocketCommand>;
    const socketFile = read(attachment.socketPath);
    if (!socketFile || socketFile.hash !== attachment.socketHash)
      throw new RangeError('Socket definition changed during projection.');
    const socketSet = parseAnimationSocketSet(socketFile.source, source);
    const selectedIds = new Set(
      socketSet.sockets
        .filter((s) => s.skeletonId === skin.skeletonId)
        .map((s) => s.id),
    );
    owners.set(attachment.ownerObjectId, {
      objectId: attachment.ownerObjectId,
      bindMatrix: skin.bindMatrix,
      sockets: result.sockets.filter((s) => selectedIds.has(s.id)),
    });
    ownerKeys.set(attachment.ownerObjectId, key);
  }
  const authored = new Map(
    [...objects].map(([id, d]) => [
      id,
      d.worldMatrix ??
        animationPoseMatrix({
          translation: [...d.transform3d!.position],
          rotation: [...d.transform3d!.rotation],
          scale: [...d.transform3d!.scale],
        }),
    ]),
  );
  const matrices = resolveAnimationSocketAttachments(
    authored,
    [...owners.values()],
    attachments,
  );
  return {
    ...snapshot,
    payload: {
      ...snapshot.payload,
      drawables: snapshot.payload.drawables.map((d) =>
        matrices.has(d.objectId)
          ? { ...d, worldMatrix: matrices.get(d.objectId)! }
          : d,
      ),
    },
  };
}
