import { readFileSync, lstatSync } from 'node:fs';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { parseAnimationSceneBinding } from '../resource-validation/animation-scene-binding-parser.js';
import { parseAnimationRootMotionBinding } from '../resource-validation/animation-root-motion-binding.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { sampleAnimationRootMotion } from './animation-root-motion.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import { animationScriptMachines, animationScriptLayers } from './animation-script-resources.ts';
import { parseAnimationLayerBinding } from '../resource-validation/animation-layer-binding-parser.js';
import { consumeAnimationLayerRootMotion } from './animation-layer-root-motion.ts';
import { consumeAnimationMachineRootMotion } from './animation-root-motion.ts';
import { animationRetargetResources } from './animation-retarget-resources.ts';
import { consumeAnimationRetargetRootMotion } from './animation-retarget-root-motion.ts';
/** Capture immutable admitted clip sources before authoritative execution.
 * Graph-root policies are not silently approximated by a single leaf. */
export function animationRootMotionResources(
  root: string,
  documents: readonly {
    objects: readonly {
      enabled?: boolean;
      components: readonly {
        enabled?: boolean;
        type: string;
        data: Record<string, unknown>;
      }[];
    }[];
  }[],
) {
  const resources: Record<
    string,
    { sourceHash: string; source: AnimationSource }
  > = {};
  let bytesTotal = 0;
  for (const document of documents)
    for (const object of document.objects) {
      if (object.enabled === false) continue;
      for (const component of object.components) {
        if (
          component.enabled === false ||
          component.type !== 'render:mesh3d' ||
          component.data.rootMotion === undefined
        )
          continue;
        const binding = parseAnimationRootMotionBinding(
          component.data.rootMotion,
        );
        const animation =
          (component.data.animation as { schemaVersion?: string })
            ?.schemaVersion === '1.2.0'
            ? parseAnimationLayerBinding(component.data.animation)
            : parseAnimationSceneBinding(component.data.animation);
        if (!animation)
          throw new RangeError('ANIMATION_ROOT_MOTION_GRAPH_PENDING');
        let resource = resources[animation.sourcePath];
        if (!resource) {
          if (Object.keys(resources).length >= 128)
            throw new RangeError('Root motion resource count budget.');
          assertModelTransactionPaths(root, [animation.sourcePath]);
          const path = join(root, animation.sourcePath),
            stat = lstatSync(path);
          if (
            !stat.isFile() ||
            stat.size > ANIMATION_RESOURCE_SAFETY.sourceBytes ||
            bytesTotal + stat.size > 64 * 1024 * 1024
          )
            throw new RangeError('Root motion resource byte budget.');
          const bytes = readFileSync(path);
          if (bytes.length !== stat.size)
            throw new RangeError('Root motion resource changed during read.');
          bytesTotal += bytes.length;
          resource = {
            sourceHash: createHash('sha256').update(bytes).digest('hex'),
            source: parseAnimationSource(bytes.toString('utf8')),
          };
          resources[animation.sourcePath] = resource;
        }
        if (resource.sourceHash !== binding.sourceHash)
          throw new RangeError('Root motion resource revision changed.');
        if (animation.schemaVersion === '1.4.0') {
          const captured = animationRetargetResources(root, [
            { objects: [{ components: [component] }] },
          ]).resources[animation.retarget.profilePath];
          consumeAnimationRetargetRootMotion(
            { ...captured, binding: animation },
            binding.target,
            { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
            animation.state.anchorTick,
            animation.state.anchorTick,
          );
          continue;
        }
        if (animation.schemaVersion === '1.2.0') {
          const layer = animation.layerStack;
          const admitted = animationScriptLayers(root, [
            { objects: [{ components: [component] }] },
          ])[layer.path];
          if (admitted.sourceHash !== resource.sourceHash)
            throw new RangeError('Root layer resource revision changed.');
          for (const playback of Object.values(layer.state.playbacks))
            sampleAnimationRootMotion(
              resource.source,
              playback,
              binding.target,
              playback.anchorTick,
              playback.anchorTick,
            );
          consumeAnimationLayerRootMotion(
            resource.source,
            admitted.definition,
            layer.state,
            binding.target,
            { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
            layer.state.tick,
          );
          continue;
        }
        if (animation.machine) {
          const admitted = animationScriptMachines(root, [
            { objects: [{ components: [component] }] },
          ])[animation.machine.path];
          if (admitted.sourceHash !== resource.sourceHash)
            throw new RangeError('Root machine resource revision changed.');
          for (const machineState of admitted.definition.states) {
            const playback = {
              ...animation.state,
              clipId: machineState.clipId,
              positionTick: 0,
            };
            sampleAnimationRootMotion(
              resource.source,
              playback,
              binding.target,
              playback.anchorTick,
              playback.anchorTick,
            );
          }
          const state = animation.machine.checkpoint.state;
          consumeAnimationMachineRootMotion(
            resource.source,
            state,
            binding.target,
            { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
            state.tick,
          );
        }
        const state = parseAnimationInstance(
          JSON.stringify(animation.state),
          resource.source,
        );
        sampleAnimationRootMotion(
          resource.source,
          state,
          binding.target,
          state.anchorTick,
          state.anchorTick,
        );
      }
    }
  return {
    resources,
    revisions: Object.fromEntries(
      Object.keys(resources)
        .sort()
        .map((path) => [path, resources[path].sourceHash]),
    ),
  };
}
