import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { isDeepStrictEqual } from 'node:util';
import schema from '../../schemas/animation-machine-state.schema.json' with { type: 'json' };
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { type AnimationInstance } from '../contracts/animation-bindings.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationMachine } from './animation-state-machine.ts';
import type { AnimationMachineState } from '../contracts/animation-bindings.ts';
const validate = deferredSchemaValidator(() => new Ajv2020({
  allErrors: true,
}).compile<AnimationMachineState>(schema));
export const ANIMATION_MACHINE_STATE_SCHEMA = schema;
function fail(path: string, message: string): never {
  throw new AnimationSourceError([
    { code: 'ANIMATION_MACHINE_STATE', path, message },
  ]);
}
/** Host-side restore of state against the currently validated machine and source. */
export function parseAnimationMachineState(
  text: string,
  machine: AnimationMachine,
  source: AnimationSource,
): AnimationMachineState {
  if (Buffer.byteLength(text, 'utf8') > 256 * 1024)
    fail('/', 'Machine state exceeds 256 KiB.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('/', 'Invalid machine state JSON.');
  }
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((e) => ({
        code: 'ANIMATION_MACHINE_STATE_SHAPE',
        path: animationDiagnosticPath(e),
        message: e.message ?? 'Invalid state field.',
      })),
    );
  const state = value;
  if (state.machineId !== machine.id)
    fail('/machineId', 'Machine identity changed.');
  const active = machine.states.find((s) => s.id === state.stateId);
  if (!active) fail('/stateId', 'Unknown active state.');
  for (const [id, v] of Object.entries(state.parameters)) {
    const p = machine.parameters.find((p) => p.id === id);
    if (!p || typeof p.default !== typeof v)
      fail('/parameters/' + id, 'Unknown parameter or changed type.');
  }
  for (const p of machine.parameters)
    if (!Object.hasOwn(state.parameters, p.id))
      fail('/parameters/' + p.id, 'Missing parameter.');
  const check = (instance: AnimationInstance, path: string) => {
    try {
      parseAnimationInstance(JSON.stringify(instance), source);
      animationInstancePosition(source, instance, state.tick);
    } catch (e) {
      if (e instanceof AnimationSourceError)
        throw new AnimationSourceError(
          e.diagnostics.map((d) => ({ ...d, path: path + d.path })),
        );
      fail(path, e instanceof Error ? e.message : String(e));
    }
    if (instance.instanceId !== state.instanceId)
      fail(path + '/instanceId', 'Instance identity mismatch.');
    if (
      instance.simulationTicksPerSecond !==
      state.playback.simulationTicksPerSecond
    )
      fail(path + '/simulationTicksPerSecond', 'Simulation clock mismatch.');
  };
  check(state.playback, '/playback');
  if (
    state.playback.clipId !== active.clipId ||
    state.playback.loop !== active.loop
  )
    fail('/playback', 'Active state playback definition changed.');
  if (state.transition) {
    const t = machine.transitions.find((t) => t.id === state.transition!.id),
      b = state.transition.blend;
    if (!t) fail('/transition/id', 'Unknown transition.');
    if (t.to !== state.stateId || t.durationTicks !== b.durationTicks)
      fail('/transition', 'Transition definition changed.');
    const origin = machine.states.find((s) => s.id === t.from)!;
    if (b.from.clipId !== origin.clipId || b.from.loop !== origin.loop)
      fail('/transition/blend/from', 'Transition origin changed.');
    if (
      !Number.isSafeInteger(b.startTick + b.durationTicks) ||
      b.durationTicks === 0 ||
      b.startTick > state.tick ||
      state.tick >= b.startTick + b.durationTicks
    )
      fail('/transition/blend', 'Transition is not active at the saved tick.');
    check(b.from, '/transition/blend/from');
    check(b.to, '/transition/blend/to');
    if (
      b.from.anchorTick > b.startTick ||
      b.to.anchorTick !== b.startTick ||
      b.to.positionTick !== 0
    )
      fail(
        '/transition/blend',
        'Playback anchors do not match transition start.',
      );
    if (!isDeepStrictEqual(b.to, state.playback))
      fail(
        '/transition/blend/to',
        'Target playback differs from active playback.',
      );
  }
  return state;
}
