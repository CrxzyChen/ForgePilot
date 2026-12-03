import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';
import { animationPoseMatrix } from '../engine-math/animation-math.ts';
import { resolveAnimationSocketAttachments, type AnimationSocketOwner, type AnimationSocketAttachment } from './animation-socket-follow.ts';

/** Pure editor projection: immutable admitted socket poses, current drag transforms.
 * No filesystem, schema compiler or animation advancement in the renderer. */
export function projectEditorSocketSnapshot(
  snapshot: RuntimeRenderSnapshot,
  data: {
    owners: AnimationSocketOwner[];
    attachments: AnimationSocketAttachment[];
  },
): RuntimeRenderSnapshot {
  if (!data.attachments.length) return snapshot;
  const authored = new Map(
    snapshot.payload.drawables
      .filter((d) => d.transform3d)
      .map((d) => [
        d.objectId as string,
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
    data.owners,
    data.attachments,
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
