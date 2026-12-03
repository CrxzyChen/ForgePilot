import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import { invertAnimationMatrix, multiplyAnimationMatrices } from '../engine-math/animation-math.ts';

export type AnimationSocketAttachment = {
  objectId: string;
  ownerObjectId: string;
  socketId: string;
  /** Object transform authored relative to its socket. */
  localMatrix: AnimationMatrix;
};
export type AnimationSocketOwner = {
  objectId: string;
  /** Same mesh-to-skeleton binding matrix used for the owner's skin palette. */
  bindMatrix: AnimationMatrix;
  sockets: readonly { id: string; matrix: AnimationMatrix }[];
};

/** Internal derived graph: owner world × skeleton-to-owner × final bone socket
 * × attachment local. No TRS decomposition, file writes or scene mutations.
 * Every semantic object must already have an admitted authored world matrix. */
export function resolveAnimationSocketAttachments(
  authored: ReadonlyMap<string, AnimationMatrix>,
  owners: readonly AnimationSocketOwner[],
  attachments: readonly AnimationSocketAttachment[],
): Map<string, AnimationMatrix> {
  if (owners.length > 256 || attachments.length > 256)
    throw new RangeError('Socket follower budget exceeded.');
  const ownerMap = new Map(owners.map((o) => [o.objectId, o]));
  const following = new Map(attachments.map((a) => [a.objectId, a]));
  if (ownerMap.size !== owners.length || following.size !== attachments.length)
    throw new RangeError('Duplicate socket owner or follower.');
  const ownerSockets = new Map<string, Map<string, AnimationMatrix>>();
  for (const owner of owners) {
    if (!authored.has(owner.objectId) || owner.sockets.length > 256)
      throw new RangeError('Unknown socket owner or socket budget.');
    const inverse = invertAnimationMatrix(owner.bindMatrix);
    const sockets = new Map<string, AnimationMatrix>();
    for (const socket of owner.sockets) {
      if (sockets.has(socket.id))
        throw new RangeError('Duplicate owner socket.');
      invertAnimationMatrix(socket.matrix);
      sockets.set(socket.id, multiplyAnimationMatrices(inverse, socket.matrix));
    }
    ownerSockets.set(owner.objectId, sockets);
  }
  for (const attachment of attachments) {
    if (
      !authored.has(attachment.objectId) ||
      !ownerSockets.get(attachment.ownerObjectId)?.has(attachment.socketId)
    )
      throw new RangeError('Unresolved socket follower identity.');
    invertAnimationMatrix(attachment.localMatrix);
  }
  const result = new Map<string, AnimationMatrix>(),
    visiting = new Set<string>();
  const resolve = (id: string, depth: number): AnimationMatrix => {
    if (depth > 64 || visiting.has(id))
      throw new RangeError('Socket follower cycle or depth budget.');
    const cached = result.get(id);
    if (cached) return cached;
    visiting.add(id);
    const attachment = following.get(id);
    const matrix = attachment
      ? multiplyAnimationMatrices(
          multiplyAnimationMatrices(
            resolve(attachment.ownerObjectId, depth + 1),
            ownerSockets
              .get(attachment.ownerObjectId)!
              .get(attachment.socketId)!,
          ),
          attachment.localMatrix,
        )
      : authored.get(id);
    if (!matrix) throw new RangeError('Unknown authored socket object.');
    invertAnimationMatrix(matrix);
    result.set(id, [...matrix]);
    visiting.delete(id);
    return result.get(id)!;
  };
  for (const id of [...following.keys()].sort()) resolve(id, 0);
  return new Map(
    [...following.keys()].sort().map((id) => [id, result.get(id)!]),
  );
}
