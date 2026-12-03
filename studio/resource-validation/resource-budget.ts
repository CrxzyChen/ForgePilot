import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/project-resource-budget.schema.json' with { type: 'json' };
import { ProjectError } from '../contracts/project.ts';
import { resourceBudgetDefaults, type ProjectResourceBudget, type ResolvedResourceBudget } from '../contracts/resource-budget.ts';
import { deferredSchemaValidator } from './deferred-schema-validator.ts';

const validate = deferredSchemaValidator(() => new Ajv2020({ allErrors: true, strict: true }).compile(schema));
/** Resource capacities are project targets; parser safety remains engine-owned. */
export function resolveProjectResourceBudget(value: unknown): ResolvedResourceBudget {
  if (!validate.validate(value))
    throw new ProjectError('PROJECT_RESOURCE_BUDGET_INVALID', JSON.stringify(validate.validate.errors));
  const policy = value as ProjectResourceBudget;
  const result = resourceBudgetDefaults(policy.projectScale, policy.targetDevice);
  return { ...result, version: policy.version === 'project-resource-budget/3' ? 'resource-budget/3'
    : policy.version === 'project-resource-budget/2' ? 'resource-budget/2' : 'resource-budget/1',
    limits: { ...result.limits, ...policy.limits } };
}
