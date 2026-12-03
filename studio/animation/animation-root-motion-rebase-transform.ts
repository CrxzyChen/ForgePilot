import type { AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import type { AnimationRetargetResource } from './animation-retarget-binding.ts';
import { rebaseAnimationRetargetRootMotion } from './animation-retarget-root-motion.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import { rebaseAnimationLayerRootMotion } from './animation-layer-root-motion.ts';
import { rebaseAnimationRootMotion, rebaseAnimationMachineRootMotion, type AnimationRootMotionDelta } from './animation-root-motion.ts';
import { type AnimationRootMotionTarget } from '../contracts/animation-bindings.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import type { AnimationMachineState } from '../contracts/animation-bindings.ts';
/** Authoring transform uses degrees in the same ZYX convention as the host. */
export function rebaseRootMotionTransform(
  source: AnimationSource,
  state: AnimationInstance | AnimationMachineState | AnimationLayerInstance,
  target: AnimationRootMotionTarget,
  data: Record<string, unknown>,
  enabled: boolean,
  stack?: AnimationLayerStack,
  retarget?: AnimationRetargetResource,
) {
  const position = data.position as { x: number; y: number; z: number };
  const rotation = data.rotation as { x: number; y: number; z: number };
  if (
    !position ||
    !rotation ||
    ![
      position.x,
      position.y,
      position.z,
      rotation.x,
      rotation.y,
      rotation.z,
    ].every(Number.isFinite)
  )
    throw new RangeError('Invalid root motion actor transform.');
  const [x, y, z] = [rotation.x, rotation.y, rotation.z].map(
    (v) => (v * Math.PI) / 360,
  );
  const [sx, sy, sz] = [x, y, z].map(Math.sin),
    [cx, cy, cz] = [x, y, z].map(Math.cos);
  const initialActor: AnimationRootMotionDelta = {
    translation: [position.x, position.y, position.z],
    rotation: [
      sx * cy * cz - cx * sy * sz,
      cx * sy * cz + sx * cy * sz,
      cx * cy * sz - sx * sy * cz,
      cx * cy * cz + sx * sy * sz,
    ],
  };
  if ('stackId' in state && !stack)
    throw new RangeError('Missing root motion layer definition.');
  const actor = retarget
    ? rebaseAnimationRetargetRootMotion(
        retarget,
        target,
        initialActor,
        retarget.binding.state.anchorTick,
        enabled,
      )
    : 'stackId' in state
      ? rebaseAnimationLayerRootMotion(
          source,
          stack!,
          state,
          target,
          initialActor,
          enabled,
        )
      : 'machineId' in state
        ? rebaseAnimationMachineRootMotion(
            source,
            state,
            target,
            initialActor,
            enabled,
          )
        : rebaseAnimationRootMotion(
            source,
            state,
            target,
            initialActor,
            state.anchorTick,
            enabled,
          );
  const [qx, qy, qz, qw] = actor.rotation,
    [px, py, pz] = actor.translation;
  return {
    ...data,
    position: { x: px, y: py, z: pz },
    rotation: {
      x:
        (Math.atan2(2 * (qw * qx + qy * qz), 1 - 2 * (qx * qx + qy * qy)) *
          180) /
        Math.PI,
      y:
        (Math.asin(Math.max(-1, Math.min(1, 2 * (qw * qy - qz * qx)))) * 180) /
        Math.PI,
      z:
        (Math.atan2(2 * (qw * qz + qx * qy), 1 - 2 * (qy * qy + qz * qz)) *
          180) /
        Math.PI,
    },
  };
}
