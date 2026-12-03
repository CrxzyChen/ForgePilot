import { deferredSchemaValidator } from '../resource-validation/deferred-schema-validator.ts';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/animation-machine.schema.json' with { type: 'json' };
import { animationDiagnosticPath } from '../resource-validation/animation-diagnostic.ts';
import { AnimationSourceError, type AnimationSource } from '../contracts/animation-source.ts';
import { validateAnimationMachine, type AnimationMachine } from './animation-state-machine.ts';
export const ANIMATION_MACHINE_SCHEMA = schema;
const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true }).compile<AnimationMachine>(
  schema,
));
const fail = (path: string, message: string): never => {
  throw new AnimationSourceError([
    { code: 'ANIMATION_MACHINE', path, message },
  ]);
};
/** Host-side parser; keep AJV out of renderer modules under strict CSP. */
export function parseAnimationMachine(
  text: string,
  source: AnimationSource,
): AnimationMachine {
  if (Buffer.byteLength(text, 'utf8') > 2 * 1024 * 1024)
    fail('/', 'Machine exceeds 2 MiB budget.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail('/', 'Invalid machine JSON.');
  }
  if (!validate.validate(value))
    throw new AnimationSourceError(
      (validate.validate.errors ?? []).slice(0, 32).map((error) => ({
        code: 'ANIMATION_MACHINE_SHAPE',
        path: animationDiagnosticPath(error),
        message: error.message ?? 'Invalid field.',
      })),
    );
  const machine = value;
  for (const [name, items] of [
    ['parameters', machine.parameters],
    ['states', machine.states],
    ['transitions', machine.transitions],
  ] as const) {
    const ids = new Set<string>();
    items.forEach((item, i) => {
      if (ids.has(item.id)) fail(`/${name}/${i}/id`, 'Duplicate identity.');
      ids.add(item.id);
    });
  }
  const states = new Set(machine.states.map((s) => s.id));
  if (!states.has(machine.entryStateId))
    fail('/entryStateId', 'Unknown entry state.');
  machine.states.forEach((state, i) => {
    if (!source.clips.some((c) => c.id === state.clipId))
      fail(`/states/${i}/clipId`, 'Unknown clip.');
  });
  machine.transitions.forEach((t, i) => {
    for (const key of ['from', 'to'] as const)
      if (!states.has(t[key]))
        fail(`/transitions/${i}/${key}`, 'Unknown state.');
    t.conditions.forEach((c, j) => {
      const path = `/transitions/${i}/conditions/${j}`,
        p = machine.parameters.find((p) => p.id === c.parameterId);
      if (!p) return fail(path + '/parameterId', 'Unknown parameter.');
      if (typeof p.default !== typeof c.value)
        fail(path + '/value', 'Condition type does not match parameter.');
      if (c.operator !== 'eq' && typeof c.value !== 'number')
        fail(path + '/operator', 'Ordered comparison requires a number.');
    });
  });
  validateAnimationMachine(machine, source);
  return machine;
}
