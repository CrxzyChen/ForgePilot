import type { SceneDocument } from '../contracts/scene-documents.ts';
import { sceneSocketAttachments } from './animation-socket-binding.ts';
import { prepareSocketRuntime } from './animation-socket-runtime.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationSocketSet } from './animation-socket-parser.ts';
import { sampleAnimationSocketCommand } from './animation-socket-command.ts';
import { animationIdentity } from '../engine-math/animation-math.ts';
import { resolveAnimationSocketAttachments, type AnimationSocketOwner } from './animation-socket-follow.ts';

/** Validate saved bindings at each owner's checkpoint. Different owners may have
 * different saved ticks; graph validation is independent of those tick values. */
export function validateSceneSocketBindings(
  root: string,
  scene: SceneDocument,
) {
  const attachments = sceneSocketAttachments(scene);
  const resources = prepareSocketRuntime(root, [scene]);
  const owners = new Map<string, AnimationSocketOwner>();
  const keys = new Map<string, string>();
  for (const attachment of attachments) {
    for (const id of [attachment.objectId, attachment.ownerObjectId]) {
      const object = scene.objects.find((o) => o.id === id)!;
      if (
        object.components.filter(
          (c) => c.type === 'render:mesh3d' && c.enabled !== false,
        ).length !== 1
      )
        throw new RangeError('Socket object must have one enabled mesh.');
    }
    const owner = scene.objects.find((o) => o.id === attachment.ownerObjectId)!;
    const mesh = owner.components.find(
      (c) => c.id === attachment.ownerComponentId,
    )!;
    const raw = mesh.data.animation;
    const binding =
      (raw as { schemaVersion?: string })?.schemaVersion === '1.2.0'
        ? parseAnimationLayerBinding(raw)
        : parseAnimationSceneBinding(raw);
    if (!binding) throw new RangeError('Socket owner animation missing.');
    const source = parseAnimationSource(
      resources.read(binding.sourcePath)!.source,
    );
    const skin = source.skins.find((s) => s.id === binding.skinId);
    if (!skin || skin.meshResourceId !== mesh.data.mesh)
      throw new RangeError('Socket owner skin does not match mesh.');
    const set = parseAnimationSocketSet(
      resources.read(attachment.socketPath)!.source,
      source,
    );
    if (
      !set.sockets.some(
        (s) => s.id === attachment.socketId && s.skeletonId === skin.skeletonId,
      )
    )
      throw new RangeError(
        'Socket does not belong to selected owner skeleton.',
      );
    const key = JSON.stringify([
      attachment.ownerComponentId,
      attachment.socketPath,
      attachment.sourceHash,
      attachment.socketHash,
    ]);
    if (keys.has(owner.id) && keys.get(owner.id) !== key)
      throw new RangeError('Conflicting socket resources for one owner.');
    keys.set(owner.id, key);
    if (owners.has(owner.id)) continue;
    const sample = sampleAnimationSocketCommand(
      {
        path: binding.sourcePath,
        ...(mesh.data.rootMotion ? { rootMotion: mesh.data.rootMotion } : {}),
        ...(mesh.data.constraints
          ? { constraints: mesh.data.constraints }
          : {}),
        expectedSourceHash: attachment.sourceHash,
        socketPath: attachment.socketPath,
        expectedSocketHash: attachment.socketHash,
        simulationTick:
          binding.schemaVersion === '1.2.0'
            ? binding.layerStack.state.tick
            : binding.schemaVersion === '1.4.0'
              ? binding.state.anchorTick
              : (binding.machine?.checkpoint.state.tick ?? 0),
        ...(binding.schemaVersion === '1.4.0'
          ? { retarget: binding }
          : binding.schemaVersion === '1.2.0'
            ? { layerStack: binding.layerStack }
            : binding.machine
              ? { machine: binding.machine }
              : { playback: binding.state }),
      },
      resources.read,
    );
    owners.set(owner.id, {
      objectId: owner.id,
      bindMatrix: skin.bindMatrix,
      sockets: sample.sockets,
    });
  }
  resolveAnimationSocketAttachments(
    new Map(scene.objects.map((o) => [o.id, animationIdentity()])),
    [...owners.values()],
    attachments,
  );
  return {
    owners: [...owners.values()],
    attachments,
    revisions: resources.revisions,
  };
}
