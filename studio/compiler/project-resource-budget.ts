import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { RESOURCE_BUDGET_PATH, resourceBudgetDefaults } from '../contracts/resource-budget.ts';
import { ProjectError } from '../contracts/project.ts';
import { resolveProjectResourceBudget } from '../resource-validation/resource-budget.ts';

export function hasProjectResourceBudget(root: string) {
  try { lstatSync(join(root, RESOURCE_BUDGET_PATH)); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/** Use the compiler's revision-tracked reader, including final source revalidation. */
export function readProjectResourceBudget(root: string, read: (path: string, limit: number) => string) {
  if (!hasProjectResourceBudget(root)) return { present: false, policy: resourceBudgetDefaults() };
  let value: unknown;
  try { value = JSON.parse(read(RESOURCE_BUDGET_PATH, 64 * 1024)); }
  catch (error) {
    if (error instanceof ProjectError) throw error;
    throw new ProjectError('PROJECT_RESOURCE_BUDGET_INVALID', 'Expected bounded UTF-8 project budget JSON.');
  }
  return { present: true, policy: resolveProjectResourceBudget(value) };
}
