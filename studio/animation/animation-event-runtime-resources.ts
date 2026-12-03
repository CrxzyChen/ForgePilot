import { readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationEventBinding } from './animation-event-binding.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { parseAnimationEventSet } from './animation-events-parser.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import type { SceneDocument } from '../contracts/scene-documents.ts';

/** Immutable event metadata captured before script execution. Runtime dispatch
 * must use these bytes and include revisions in the execution identity. */
export function animationEventRuntimeResources(
  root: string,
  documents: readonly Pick<SceneDocument, 'objects'>[],
) {
  const files = new Map<string, { source: string; hash: string }>();
  let total = 0;
  const read = (path: string, limit: number) => {
    const cached = files.get(path);
    if (cached) return cached;
    if (files.size >= 512) throw new RangeError('Event resource count budget.');
    assertModelTransactionPaths(root, [path]);
    const absolute = join(root, path),
      stat = lstatSync(absolute);
    if (
      !stat.isFile() ||
      stat.size > limit ||
      total + stat.size > 64 * 1024 * 1024
    )
      throw new RangeError('Event resource byte budget.');
    const bytes = readFileSync(absolute);
    if (bytes.length !== stat.size)
      throw new RangeError('Event resource changed during read.');
    total += bytes.length;
    const value = {
      source: bytes.toString('utf8'),
      hash: createHash('sha256').update(bytes).digest('hex'),
    };
    files.set(path, value);
    return value;
  };
  const resources: Record<
    string,
    {
      sourcePath: string;
      sourceHash: string;
      eventPath: string;
      eventHash: string;
      animationId: string;
      ticksPerSecond: number;
      clips: { id: string; durationTicks: number }[];
      definition: ReturnType<typeof parseAnimationEventSet>;
    }
  > = {};
  for (const document of documents)
    for (const object of document.objects) {
      if (object.enabled === false) continue;
      for (const component of object.components) {
        if (
          component.enabled === false ||
          component.type !== 'render:mesh3d' ||
          component.data.eventBinding === undefined
        )
          continue;
        const binding = parseAnimationEventBinding(component.data.eventBinding),
          raw = component.data.animation;
        const animation =
          (raw as { schemaVersion?: string })?.schemaVersion === '1.2.0'
            ? parseAnimationLayerBinding(raw)
            : parseAnimationSceneBinding(raw);
        if (!animation)
          throw new RangeError('Event binding requires mesh animation.');
        const sourcePath =
          animation.schemaVersion === '1.4.0'
            ? animation.retarget.sourcePath
            : animation.sourcePath;
        const sourceFile = read(sourcePath, ANIMATION_RESOURCE_SAFETY.sourceBytes),
          eventFile = read(binding.eventPath, 256 * 1024);
        if (
          sourceFile.hash !== binding.sourceHash ||
          eventFile.hash !== binding.eventHash
        )
          throw new RangeError('Event binding resource revision changed.');
        const source = parseAnimationSource(sourceFile.source),
          definition = parseAnimationEventSet(eventFile.source, source);
        if (animation.schemaVersion !== '1.2.0')
          parseAnimationInstance(JSON.stringify(animation.state), source);
        if (
          animation.schemaVersion === '1.4.0' &&
          sourceFile.hash !== animation.retarget.sourceHash
        )
          throw new RangeError('Retarget event source revision changed.');
        const key = JSON.stringify([sourcePath, binding.eventPath]);
        resources[key] = {
          sourcePath,
          sourceHash: sourceFile.hash,
          eventPath: binding.eventPath,
          eventHash: eventFile.hash,
          animationId: source.animationId,
          ticksPerSecond: source.ticksPerSecond,
          clips: source.clips.map(({ id, durationTicks }) => ({
            id,
            durationTicks,
          })),
          definition,
        };
      }
    }
  return {
    resources,
    revisions: Object.fromEntries(
      [...files]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([path, file]) => [path, file.hash]),
    ),
  };
}
