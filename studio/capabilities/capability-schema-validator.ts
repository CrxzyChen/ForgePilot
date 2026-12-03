import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import descriptor from '../../schemas/capability-descriptor.schema.json' with { type: 'json' };
import core from '../../schemas/core-capability.schema.json' with { type: 'json' };
import twoD from '../../schemas/capability-2d.schema.json' with { type: 'json' };
import threeD from '../../schemas/capability-3d.schema.json' with { type: 'json' };
import ui from '../../schemas/capability-ui.schema.json' with { type: 'json' };
import contract from '../../schemas/capability-contract.schema.json' with { type: 'json' };
import contractV2 from '../../schemas/capability-contract-v2.schema.json' with { type: 'json' };
import support from '../../schemas/component-runtime-support.schema.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';

// Statically bundled schema closure: discovery must not rely on a source-tree path.
let validators: Map<string, ValidateFunction> | undefined;
function initializeValidators(): Map<string, ValidateFunction> {
  if (!validators) {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    for (const schema of [
      descriptor,
      core,
      twoD,
      threeD,
      ui,
      contract,
      contractV2,
      support,
    ])
      ajv.addSchema(schema);
    validators = new Map(
      [core, twoD, threeD, ui].map((schema) => [
        schema.$id,
        ajv.getSchema(schema.$id)!,
      ]),
    );
  }
  return validators;
}

/** IDs of the actual statically bundled and compiled descriptor validators. */
export function bundledCapabilitySchemaIds(): string[] {
  return [...initializeValidators().keys()];
}

export function validateCapabilityDescriptor(value: unknown): void {
  const validators = initializeValidators();
  const schemaId =
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    'schemaId' in value
      ? value.schemaId
      : undefined;
  const validate =
    typeof schemaId === 'string' ? validators.get(schemaId) : undefined;
  if (!validate || !validate(value)) {
    throw new ProjectError(
      'CAPABILITY_DESCRIPTOR_INVALID',
      'Capability descriptor does not match its bundled schema.',
      {
        schemaId,
        errors: validate?.errors ? structuredClone(validate.errors) : [],
      },
    );
  }
}
