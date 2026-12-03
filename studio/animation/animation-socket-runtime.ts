import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { sceneSocketAttachments, projectSceneSocketSnapshot } from './animation-socket-binding.ts';
import type { SceneDocument } from '../contracts/scene-documents.ts';
import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';

/** Capture socket dependencies before script execution. The same immutable bytes
 * define the execution revision and the derived output; scripts cannot make the
 * projection read new resources after the host has run. */
export function prepareSocketRuntime(
  root: string,
  documents: readonly Pick<SceneDocument, 'objects'>[],
) {
  const files = new Map<
    string,
    { path: string; source: string; hash: string }
  >();
  let total = 0;
  const capture = (path: string, limit: number) => {
    if (files.has(path)) return;
    if (files.size >= 512)
      throw new RangeError('Socket runtime dependency count exceeded.');
    assertModelTransactionPaths(root, [path]);
    const stat = lstatSync(join(root, path));
    if (
      !stat.isFile() ||
      stat.size > limit ||
      total + stat.size > 64 * 1024 * 1024
    )
      throw new RangeError('Socket runtime dependency bytes exceeded.');
    const bytes = readFileSync(join(root, path));
    if (bytes.length !== stat.size)
      throw new RangeError('Socket runtime dependency changed while reading.');
    total += bytes.length;
    files.set(path, {
      path,
      source: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
    });
  };
  for (const document of documents)
    for (const attachment of sceneSocketAttachments(document)) {
      capture(attachment.socketPath, 256 * 1024);
      const owner = document.objects.find(
        (o) => o.id === attachment.ownerObjectId,
      )!;
      const animation = owner.components.find(
        (c) => c.id === attachment.ownerComponentId,
      )!.data.animation as
        | {
            sourcePath?: string;
            layerStack?: { path: string };
            machine?: { path: string };
            retarget?: {
              sourcePath: string;
              sourceHash: string;
              targetHash: string;
              profilePath: string;
              profileHash: string;
            };
          }
        | undefined;
      if (!animation?.sourcePath)
        throw new RangeError('Socket runtime owner animation missing.');
      capture(animation.sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes);
      if (
        files.get(attachment.socketPath)!.hash !== attachment.socketHash ||
        files.get(animation.sourcePath)!.hash !== attachment.sourceHash
      )
        throw new RangeError('Socket runtime resource revision changed.');
      if (animation.layerStack)
        capture(animation.layerStack.path, 4 * 1024 * 1024);
      if (animation.machine) capture(animation.machine.path, 2 * 1024 * 1024);
      if (animation.retarget) {
        const r = animation.retarget;
        capture(r.sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes);
        capture(r.profilePath, 256 * 1024);
        if (
          files.get(r.sourcePath)!.hash !== r.sourceHash ||
          files.get(r.profilePath)!.hash !== r.profileHash ||
          files.get(animation.sourcePath)!.hash !== r.targetHash
        )
          throw Error('ANIMATION_RETARGET_STALE');
      }
      const constraints = owner.components.find(
        (c) => c.id === attachment.ownerComponentId,
      )!.data.constraints as
        { constraintPath: string; constraintHash: string } | undefined;
      if (constraints) {
        capture(constraints.constraintPath, 256 * 1024);
        if (
          files.get(constraints.constraintPath)!.hash !==
          constraints.constraintHash
        )
          throw new RangeError('Socket constraint revision changed.');
      }
    }
  return {
    read: (path: string) => files.get(path) ?? null,
    revisions: Object.fromEntries(
      [...files]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([path, file]) => [path, file.hash]),
    ),
    project: (snapshot: RuntimeRenderSnapshot, scene: SceneDocument) =>
      projectSceneSocketSnapshot(
        snapshot,
        scene,
        (path) => files.get(path) ?? null,
      ),
  };
}
