import { parseAnimationMachine } from './animation-machine-parser.ts';
import { parseAnimationMachineState } from './animation-machine-state-parser.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { createAnimationMachineState, stepAnimationMachine, sampleAnimationMachine, sampleAnimationMachineSkin } from './animation-state-machine.ts';
const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_MACHINE_SAMPLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'machinePath',
    'expectedMachineHash',
    'simulationTick',
    'simulationTicksPerSecond',
    'instanceId',
    'checkpoint',
  ],
  properties: {
    path: { type: 'string', pattern: '^animations/.+\\.animation\\.json$' },
    expectedSourceHash: hash,
    machinePath: {
      type: 'string',
      pattern: '^animations/machines/[a-z0-9][a-z0-9_-]*\\.machine\\.json$',
      maxLength: 240,
    },
    expectedMachineHash: hash,
    simulationTick: {
      type: 'integer',
      minimum: 0,
      maximum: Number.MAX_SAFE_INTEGER,
    },
    simulationTicksPerSecond: { type: 'integer', minimum: 1, maximum: 1000 },
    instanceId: {
      type: 'string',
      pattern: '^animation-instance:[a-z0-9][a-z0-9_./-]*$',
      maxLength: 160,
    },
    checkpoint: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          additionalProperties: false,
          required: ['sourceHash', 'machineHash', 'state'],
          properties: {
            sourceHash: hash,
            machineHash: hash,
            state: { type: 'object' },
          },
        },
      ],
    },
    parameters: {
      type: 'object',
      maxProperties: 128,
      additionalProperties: {
        anyOf: [{ type: 'number' }, { type: 'boolean' }],
      },
    },
  },
};
export function sampleAnimationMachineCommand(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    machinePath: string;
    expectedMachineHash: string;
    simulationTick: number;
    simulationTicksPerSecond: number;
    instanceId: string;
    checkpoint: null | {
      sourceHash: string;
      machineHash: string;
      state: unknown;
    };
    parameters?: Record<string, number | boolean>;
  };
  const fail = (path: string, message: string): never => {
    throw new AnimationSourceError([
      { code: 'ANIMATION_MACHINE_COMMAND', path, message },
    ]);
  };
  const sourceFile = read(args.path),
    machineFile = read(args.machinePath);
  if (!sourceFile || sourceFile.hash !== args.expectedSourceHash)
    return fail('/expectedSourceHash', 'Animation source changed or missing.');
  if (!machineFile || machineFile.hash !== args.expectedMachineHash)
    return fail(
      '/expectedMachineHash',
      'Machine definition changed or missing.',
    );
  const source = parseAnimationSource(sourceFile.source),
    machine = parseAnimationMachine(machineFile.source, source);
  let state;
  if (args.checkpoint) {
    if (
      args.checkpoint.machineHash !== machineFile.hash ||
      args.checkpoint.sourceHash !== sourceFile.hash
    )
      return fail(
        '/checkpoint',
        'Checkpoint revisions no longer match resources.',
      );
    const previous = parseAnimationMachineState(
      JSON.stringify(args.checkpoint.state),
      machine,
      source,
    );
    if (
      previous.instanceId !== args.instanceId ||
      previous.playback.simulationTicksPerSecond !==
        args.simulationTicksPerSecond
    )
      return fail('/checkpoint', 'Checkpoint instance or clock mismatch.');
    state = stepAnimationMachine(
      machine,
      previous,
      args.simulationTick,
      args.parameters,
    );
  } else {
    if (args.parameters && Object.keys(args.parameters).length)
      return fail(
        '/parameters',
        'Create at defaults, then update parameters at the next fixed tick.',
      );
    state = createAnimationMachineState(
      machine,
      source,
      args.instanceId,
      args.simulationTicksPerSecond,
      args.simulationTick,
    );
  }
  return {
    checkpoint: {
      sourceHash: sourceFile.hash,
      machineHash: machineFile.hash,
      state,
    },
    poses: sampleAnimationMachine(source, state),
    palettes: source.skins.map((skin) => ({
      skinId: skin.id,
      bones: [...sampleAnimationMachineSkin(source, state, skin.id)].map(
        ([boneId, matrix]) => ({ boneId, matrix }),
      ),
    })),
    scope:
      'Read-only fixed-tick machine CPU sampling; no project writes or rendered frame.',
  };
}
