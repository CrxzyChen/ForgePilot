import type { AnimationMachineState } from '../contracts/animation-bindings.ts';
import { animationSkinPalette } from './animation-skinning.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';

import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import { sampleAnimationCrossfade } from './animation-crossfade.ts';

export type AnimationMachine = {
  schemaVersion: '1.0.0';
  id: string;
  entryStateId: string;
  parameters: { id: string; default: number | boolean }[];
  states: { id: string; clipId: string; loop: boolean }[];
  transitions: {
    id: string;
    from: string;
    to: string;
    priority: number;
    durationTicks: number;
    conditions: {
      parameterId: string;
      operator: 'eq' | 'gt' | 'lt';
      value: number | boolean;
    }[];
  }[];
};
const safeTick = (tick: number) => Number.isSafeInteger(tick) && tick >= 0;
/** Internal typed definition validation; external JSON schema integration follows separately. */
export function validateAnimationMachine(
  machine: AnimationMachine,
  source: AnimationSource,
) {
  if (
    machine.schemaVersion !== '1.0.0' ||
    !machine.id ||
    !machine.states.length ||
    machine.states.length > 256 ||
    machine.transitions.length > 1024 ||
    machine.parameters.length > 128
  )
    throw new RangeError('Invalid machine version, identity or budget.');
  for (const items of [
    machine.states,
    machine.parameters,
    machine.transitions,
  ]) {
    if (
      new Set(items.map((x) => x.id)).size !== items.length ||
      items.some((x) => !x.id)
    )
      throw new RangeError('Duplicate or empty machine identity.');
  }
  if (!machine.states.some((s) => s.id === machine.entryStateId))
    throw new RangeError('Unknown entry state.');
  for (const state of machine.states)
    if (!source.clips.some((c) => c.id === state.clipId))
      throw new RangeError('Unknown state clip.');
  for (const p of machine.parameters)
    if (typeof p.default !== 'boolean' && !Number.isFinite(p.default))
      throw new RangeError('Invalid parameter default.');
  for (const t of machine.transitions) {
    if (
      !machine.states.some((s) => s.id === t.from) ||
      !machine.states.some((s) => s.id === t.to) ||
      !Number.isSafeInteger(t.priority) ||
      !safeTick(t.durationTicks) ||
      t.conditions.length > 128
    )
      throw new RangeError('Invalid transition reference or timing.');
    for (const c of t.conditions) {
      const p = machine.parameters.find((p) => p.id === c.parameterId);
      if (
        !p ||
        typeof p.default !== typeof c.value ||
        (typeof c.value === 'number' && !Number.isFinite(c.value)) ||
        !['eq', 'gt', 'lt'].includes(c.operator) ||
        (c.operator !== 'eq' && typeof c.value !== 'number')
      )
        throw new RangeError('Invalid transition condition.');
    }
  }
}
export function createAnimationMachineState(
  machine: AnimationMachine,
  source: AnimationSource,
  instanceId: string,
  simulationTicksPerSecond: number,
  tick = 0,
): AnimationMachineState {
  validateAnimationMachine(machine, source);
  if (
    !instanceId ||
    !safeTick(tick) ||
    !Number.isSafeInteger(simulationTicksPerSecond) ||
    simulationTicksPerSecond < 1 ||
    simulationTicksPerSecond > 1000
  )
    throw new RangeError('Invalid machine instance clock.');
  const entry = machine.states.find((s) => s.id === machine.entryStateId)!;
  return {
    schemaVersion: '1.0.0',
    machineId: machine.id,
    instanceId,
    tick,
    stateId: entry.id,
    parameters: Object.fromEntries(
      machine.parameters.map((p) => [p.id, p.default]),
    ),
    transition: null,
    playback: {
      schemaVersion: '1.0.0',
      instanceId,
      animationId: source.animationId,
      clipId: entry.clipId,
      simulationTicksPerSecond,
      anchorTick: tick,
      positionTick: 0,
      speed: { numerator: 1, denominator: 1 },
      playing: true,
      loop: entry.loop,
    },
  };
}
export { stepAnimationMachine } from './animation-machine-step.js';
export function sampleAnimationMachine(
  source: AnimationSource,
  state: AnimationMachineState,
) {
  return state.transition
    ? sampleAnimationCrossfade(source, state.transition.blend, state.tick).poses
    : sampleAnimationInstance(source, state.playback, state.tick).poses;
}

/** Blend local poses before hierarchical transforms and inverse bind matrices. */
export function sampleAnimationMachineSkin(
  source: AnimationSource,
  state: AnimationMachineState,
  skinId: string,
) {
  const poses = sampleAnimationMachine(source, state);
  return animationSkinPalette(
    source,
    skinId,
    new Map(poses.map((p) => [p.id, p.pose])),
  );
}
