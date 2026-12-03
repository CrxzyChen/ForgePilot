import schema from '../../schemas/animation-machine.schema.json' with { type: 'json' };
import { ANIMATION_MACHINE_PREVIEW_SCHEMA, previewAnimationMachine } from './animation-machine-authoring.ts';
import { parseAnimationMachine } from './animation-machine-parser.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import type { AnimationMachine } from './animation-state-machine.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
const action = (
  kind: string,
  fields: Record<
    string,
    import('../contracts/commands/json.ts').JsonSchemaDocument
  >,
) => ({
  type: 'object',
  additionalProperties: false,
  required: ['kind', ...Object.keys(fields)],
  properties: { kind: { const: kind }, ...fields },
});
const p = ANIMATION_MACHINE_PREVIEW_SCHEMA.properties;
export const ANIMATION_MACHINE_EDIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'path',
    'expectedSourceHash',
    'machinePath',
    'expectedMachineHash',
    'edits',
  ],
  properties: {
    path: p.path,
    expectedSourceHash: p.expectedSourceHash,
    machinePath: p.machinePath,
    expectedMachineHash: p.expectedSourceHash,
    edits: {
      type: 'array',
      minItems: 1,
      maxItems: 256,
      items: {
        oneOf: [
          action('state.upsert', { state: schema.properties.states.items }),
          action('state.remove', { id: schema.properties.id }),
          action('transition.upsert', {
            transition: schema.properties.transitions.items,
          }),
          action('transition.remove', { id: schema.properties.id }),
          action('parameter.upsert', {
            parameter: schema.properties.parameters.items,
          }),
          action('parameter.remove', {
            id: schema.properties.parameters.items.properties.id,
          }),
          action('entry.set', { stateId: schema.properties.entryStateId }),
        ],
      },
    },
  },
};
export type AnimationMachineEdit =
  | { kind: 'state.upsert'; state: AnimationMachine['states'][number] }
  | { kind: 'state.remove'; id: string }
  | {
      kind: 'transition.upsert';
      transition: AnimationMachine['transitions'][number];
    }
  | { kind: 'transition.remove'; id: string }
  | {
      kind: 'parameter.upsert';
      parameter: AnimationMachine['parameters'][number];
    }
  | { kind: 'parameter.remove'; id: string }
  | { kind: 'entry.set'; stateId: string };
/** Validate after the complete batch, allowing explicit removal of related edges and states together. */
export function editAnimationMachine(
  machine: AnimationMachine,
  source: AnimationSource,
  edits: AnimationMachineEdit[],
) {
  if (!edits.length || edits.length > 256)
    throw Error('ANIMATION_MACHINE_EDIT_BUDGET');
  const result = structuredClone(machine);
  const upsert = <T extends { id: string }>(items: T[], value: T) => {
    const index = items.findIndex((i) => i.id === value.id);
    if (index < 0) items.push(structuredClone(value));
    else items[index] = structuredClone(value);
  };
  const remove = <T extends { id: string }>(items: T[], id: string) => {
    const index = items.findIndex((i) => i.id === id);
    if (index < 0) throw Error('ANIMATION_MACHINE_EDIT_TARGET: ' + id);
    items.splice(index, 1);
  };
  for (const edit of edits)
    switch (edit.kind) {
      case 'state.upsert':
        upsert(result.states, edit.state);
        break;
      case 'state.remove':
        remove(result.states, edit.id);
        break;
      case 'transition.upsert':
        upsert(result.transitions, edit.transition);
        break;
      case 'transition.remove':
        remove(result.transitions, edit.id);
        break;
      case 'parameter.upsert':
        upsert(result.parameters, edit.parameter);
        break;
      case 'parameter.remove':
        remove(result.parameters, edit.id);
        break;
      case 'entry.set':
        result.entryStateId = edit.stateId;
        break;
      default:
        throw Error('ANIMATION_MACHINE_EDIT_KIND');
    }
  return parseAnimationMachine(JSON.stringify(result), source);
}
export function previewAnimationMachineEdit(
  input: unknown,
  read: (path: string) => { path: string; source: string; hash: string } | null,
) {
  const args = input as {
    path: string;
    expectedSourceHash: string;
    machinePath: string;
    expectedMachineHash: string;
    edits: AnimationMachineEdit[];
  };
  const file = read(args.path),
    definition = read(args.machinePath);
  if (
    !file ||
    file.hash !== args.expectedSourceHash ||
    !definition ||
    definition.hash !== args.expectedMachineHash
  )
    throw Error('ANIMATION_MACHINE_EDIT_STALE');
  const source = parseAnimationSource(file.source);
  const machine = editAnimationMachine(
    parseAnimationMachine(definition.source, source),
    source,
    args.edits,
  );
  return previewAnimationMachine(
    {
      path: args.path,
      expectedSourceHash: args.expectedSourceHash,
      machinePath: args.machinePath,
      expectedMachineHash: args.expectedMachineHash,
      machine,
    },
    read,
  );
}
