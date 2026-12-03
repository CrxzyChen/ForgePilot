import { consumeAnimationRootMotion, consumeAnimationMachineRootMotion, consumeAnimationRetargetRootMotion } from './animation-root-motion.ts';
import { parseAnimationRootMotionBinding, ANIMATION_ROOT_MOTION_BINDING_SCHEMA } from '../resource-validation/animation-root-motion-binding.ts';
import { type AnimationRootMotionBinding } from '../contracts/animation-bindings.ts';
import { consumeAnimationLayerRootMotion } from './animation-layer-root-motion.ts';
import { applyAnimationConstraintBinding } from './animation-constraint-binding.ts';
import { type AnimationConstraintBinding } from '../contracts/animation-bindings.ts';
import { ANIMATION_CONSTRAINT_BINDING_SCHEMA } from './animation-constraint-binding-schema.ts';
import { parseAnimationConstraints } from './animation-constraints-parser.ts';
import { parseAnimationMachine } from './animation-machine-parser.ts';
import { parseAnimationMachineState } from './animation-machine-state-parser.ts';
import { sampleAnimationMachine } from './animation-state-machine.ts';
import { type AnimationMachineState } from '../contracts/animation-bindings.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationSocketSet } from './animation-socket-parser.ts';
import { parseAnimationInstance, ANIMATION_INSTANCE_SCHEMA } from './animation-instance.ts';
import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import { sampleAnimationSockets } from './animation-sockets.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { SCENE_MESH_ANIMATION_PROPERTIES } from './animation-scene-schemas.ts';
import { resolveAnimationRetargetBinding } from './animation-retarget-binding.ts';
import { type AnimationRetargetBinding } from '../contracts/animation-bindings.ts';
import { sampleAnimationRetargetBinding } from './animation-retarget-binding-sampling.ts';
import { parseAnimationLayerStack } from './animation-layer-stack-parser.ts';
import { parseAnimationLayerInstance, sampleAnimationLayerInstance } from './animation-layer-instance.ts';
import { type AnimationLayerInstance } from '../contracts/animation-bindings.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_SOCKET_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'socketPath',
    'expectedSocketHash',
    'simulationTick',
  ],
  oneOf: [
    { required: ['playback'] },
    { required: ['layerStack'] },
    { required: ['machine'] },
    { required: ['retarget'] },
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: hash,
    socketPath: {
      type: 'string',
      pattern: '^animations/sockets/[a-z0-9][a-z0-9_-]*\\.sockets\\.json$',
      maxLength: 240,
    },
    expectedSocketHash: hash,
    simulationTick: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    },
    playback: ANIMATION_INSTANCE_SCHEMA,
    retarget: SCENE_MESH_ANIMATION_PROPERTIES.animation.oneOf.find(
      (s) => s.properties?.schemaVersion.const === '1.4.0',
    ),
    rootMotion: ANIMATION_ROOT_MOTION_BINDING_SCHEMA,
    constraints: ANIMATION_CONSTRAINT_BINDING_SCHEMA,
    machine: SCENE_MESH_ANIMATION_PROPERTIES.animation.oneOf
      .map((s) =>
        s.properties && 'machine' in s.properties
          ? s.properties.machine
          : undefined,
      )
      .find((schema) => schema !== undefined),
    layerStack: SCENE_MESH_ANIMATION_PROPERTIES.animation.oneOf
      .map((s) =>
        s.properties && 'layerStack' in s.properties
          ? s.properties.layerStack
          : undefined,
      )
      .find((schema) => schema !== undefined),
  },
};
export function sampleAnimationSocketCommand(
  input: unknown,
  read: (path: string) => { source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    socketPath: string;
    expectedSocketHash: string;
    simulationTick: number;
    playback?: AnimationInstance;
    retarget?: AnimationRetargetBinding;
    rootMotion?: AnimationRootMotionBinding;
    constraints?: AnimationConstraintBinding;
    machine?: {
      path: string;
      checkpoint: {
        sourceHash: string;
        machineHash: string;
        state: AnimationMachineState;
      };
    };
    layerStack?: {
      path: string;
      sourceHash: string;
      stackHash: string;
      state: AnimationLayerInstance;
    };
  };
  const fail = (path: string): never => {
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_SOCKET_STALE',
        path,
        message: 'Animation source or socket resource changed or is missing.',
      },
    ]);
  };
  const file = read(args.path),
    socketFile = read(args.socketPath);
  if (!file || file.hash !== args.expectedSourceHash)
    fail('/expectedSourceHash');
  if (!socketFile || socketFile.hash !== args.expectedSocketHash)
    fail('/expectedSocketHash');
  const source = parseAnimationSource(file!.source),
    set = parseAnimationSocketSet(socketFile!.source, source);
  let stackHash: string | null = null;
  let machineHash: string | null = null;
  const rootMotion = args.rootMotion
    ? parseAnimationRootMotionBinding(args.rootMotion)
    : undefined;
  if (rootMotion && rootMotion.sourceHash !== file!.hash)
    throw new RangeError('Socket root motion source or graph mismatch.');
  let poses = (() => {
    if (args.retarget) {
      if (args.machine || args.layerStack || args.playback)
        throw Error('ANIMATION_RETARGET_SOCKET_COMBINATION');
      if (
        args.retarget.sourcePath !== args.path ||
        args.retarget.retarget.targetHash !== file!.hash
      )
        fail('/retarget/sourcePath');
      const skin = source.skins.find((s) => s.id === args.retarget!.skinId);
      if (!skin) throw Error('ANIMATION_RETARGET_SKIN');
      const resource = resolveAnimationRetargetBinding(
        args.retarget,
        skin.meshResourceId,
        read,
      );
      if (rootMotion)
        return consumeAnimationRetargetRootMotion(
          resource,
          rootMotion.target,
          { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
          args.simulationTick,
          args.simulationTick,
        ).sample.poses;
      return sampleAnimationRetargetBinding(resource, args.simulationTick)
        .poses;
    }
    if (rootMotion && !args.machine && !args.layerStack)
      return consumeAnimationRootMotion(
        source,
        parseAnimationInstance(JSON.stringify(args.playback), source),
        rootMotion.target,
        { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
        args.simulationTick,
        args.simulationTick,
      ).sample.poses;
    if (args.machine) {
      const checkpoint = args.machine.checkpoint;
      if (checkpoint.sourceHash !== file!.hash)
        fail('/machine/checkpoint/sourceHash');
      const machineFile = read(args.machine.path);
      if (!machineFile || machineFile.hash !== checkpoint.machineHash)
        fail('/machine/checkpoint/machineHash');
      const definition = parseAnimationMachine(machineFile!.source, source);
      const state = parseAnimationMachineState(
        JSON.stringify(checkpoint.state),
        definition,
        source,
      );
      if (state.tick !== args.simulationTick)
        throw new AnimationSourceError([
          {
            code: 'ANIMATION_SOCKET_TICK',
            path: '/simulationTick',
            message: 'Machine checkpoint tick mismatch.',
          },
        ]);
      machineHash = machineFile!.hash;
      if (rootMotion)
        return consumeAnimationMachineRootMotion(
          source,
          state,
          rootMotion.target,
          { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
          state.tick,
        ).sample.poses;
      return sampleAnimationMachine(source, state);
    }
    if (args.layerStack) {
      if (args.layerStack.sourceHash !== file!.hash)
        fail('/layerStack/sourceHash');
      const stackFile = read(args.layerStack.path);
      if (!stackFile || stackFile.hash !== args.layerStack.stackHash)
        fail('/layerStack/stackHash');
      const stack = parseAnimationLayerStack(stackFile!.source, source);
      const state = parseAnimationLayerInstance(
        JSON.stringify(args.layerStack.state),
        source,
        stack,
      );
      if (state.tick !== args.simulationTick)
        throw new AnimationSourceError([
          {
            code: 'ANIMATION_SOCKET_TICK',
            path: '/simulationTick',
            message: 'Layer checkpoint and requested tick must match.',
          },
        ]);
      stackHash = stackFile!.hash;
      if (rootMotion)
        return consumeAnimationLayerRootMotion(
          source,
          stack,
          state,
          rootMotion.target,
          { translation: [0, 0, 0], rotation: [0, 0, 0, 1] },
          state.tick,
        ).sample.poses;
      return sampleAnimationLayerInstance(source, stack, state).poses;
    }
    return sampleAnimationInstance(
      source,
      parseAnimationInstance(JSON.stringify(args.playback), source),
      args.simulationTick,
    ).poses;
  })();
  if (args.constraints) {
    const binding = args.constraints,
      constraintFile = read(binding.constraintPath);
    if (!constraintFile || constraintFile.hash !== binding.constraintHash)
      fail('/constraints/constraintHash');
    const constrained = applyAnimationConstraintBinding(
      source,
      new Map(poses.map((p) => [p.id, p.pose])),
      {
        constraintPath: binding.constraintPath,
        sourceHash: file!.hash,
        constraintHash: constraintFile!.hash,
        definition: parseAnimationConstraints(constraintFile!.source, source),
      },
      binding,
    );
    poses = poses.map((p) => ({ ...p, pose: constrained.poses.get(p.id)! }));
  }
  return {
    sourceHash: file!.hash,
    socketHash: socketFile!.hash,
    stackHash,
    machineHash,
    simulationTick: args.simulationTick,
    socketSetId: set.id,
    sockets: sampleAnimationSockets(source, poses, set.sockets),
    space: 'skeleton',
    scope:
      'Read-only clip or final machine/layer-checkpoint socket matrices in skeleton coordinates. No scene attachment, write or rendered frame.',
  };
}
