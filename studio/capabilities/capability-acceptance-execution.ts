import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { admitCapability, type CapabilityReferences } from './capability-admission.ts';
import { executeCapabilityEvidence } from './capability-evidence-execution.ts';
import { verifyCapabilityEvidenceRevision } from './capability-evidence-revision.ts';

type ExecutionOptions = Parameters<typeof executeCapabilityEvidence>[0];
export type CapabilityAcceptanceRecipe = Omit<ExecutionOptions, 'root'> & {
  backend: 'game-runtime';
};

function identity(path: string) {
  const file = realpathSync(path);
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > 256 * 1024 * 1024)
    throw Error('ACCEPTANCE_FILE_LIMIT');
  const bytes = readFileSync(file);
  if (bytes.length > 256 * 1024 * 1024) throw Error('ACCEPTANCE_FILE_LIMIT');
  return { file, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function inputIdentity(root: string, path: string) {
  if (
    !path ||
    isAbsolute(path) ||
    path.includes('\\') ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw Error('ACCEPTANCE_PATH_INVALID');
  const file = realpathSync(join(root, path));
  const local = relative(root, file);
  if (
    isAbsolute(local) ||
    local === '..' ||
    local.startsWith('../') ||
    local.startsWith('..\\')
  )
    throw Error('ACCEPTANCE_PATH_ESCAPE');
  return identity(file);
}

/** Build/audit host only. Recipes are reviewed host code, never project metadata
 * or MCP input. This executes producers; it does not import claimed receipts.
 * PASS covers the selected explicit inputs, not full dependencies or qualification.
 */
export function executeCapabilityAcceptance(
  candidate: Parameters<typeof admitCapability>[0],
  references: CapabilityReferences,
  options: {
    root: string;
    recipes: ReadonlyMap<string, CapabilityAcceptanceRecipe>;
  },
) {
  const declaration = admitCapability(candidate, references);
  const failures: string[] = [];
  const initialInputs: Record<
    string,
    ReturnType<typeof identity>
  > = Object.create(null);
  const initialExecutables: Record<
    string,
    ReturnType<typeof identity>
  > = Object.create(null);
  const runs: Array<{
    test: string;
    acceptanceIds: string[];
    execution: ReturnType<typeof executeCapabilityEvidence>;
    finalBinding: ReturnType<typeof verifyCapabilityEvidenceRevision> | null;
  }> = [];
  const result = (state: 'NOT_RUN' | 'PASS' | 'FAIL') => ({
    version: 'capability-acceptance-execution/2' as const,
    state,
    qualification: 'NOT_EVALUATED' as const,
    inputCoverage: 'EXPLICIT_ONLY' as const,
    declaration,
    initialInputs,
    initialExecutables,
    failures,
    runs,
  });
  if (declaration.declaration !== 'READY' || !candidate.contract) {
    failures.push('ACCEPTANCE_DECLARATION_INCOMPLETE');
    return result('NOT_RUN');
  }
  const tests = new Map<string, string[]>();
  for (const acceptance of candidate.contract.acceptance) {
    const ids = tests.get(acceptance.test) ?? [];
    ids.push(acceptance.id);
    tests.set(acceptance.test, ids);
  }
  // Resolve the entire set first: no partial execution for a missing recipe.
  const selected = new Map<string, CapabilityAcceptanceRecipe>();
  for (const test of tests.keys()) {
    const recipe = options.recipes.get(test);
    if (!recipe) failures.push(`ACCEPTANCE_RECIPE_MISSING:${test}`);
    else if (recipe.backend !== candidate.contract.backend)
      failures.push(`ACCEPTANCE_BACKEND_MISMATCH:${test}`);
    else
      selected.set(test, {
        ...recipe,
        args: recipe.args ? [...recipe.args] : undefined,
        requiredInputs: [...recipe.requiredInputs],
      });
  }
  if (failures.length) return result('NOT_RUN');
  let root: string;
  try {
    root = realpathSync(options.root);
    for (const [test, recipe] of selected) {
      if (!isAbsolute(recipe.executable))
        throw Error('ACCEPTANCE_EXECUTABLE_INVALID');
      if (
        !recipe.requiredInputs.length ||
        new Set(recipe.requiredInputs).size !== recipe.requiredInputs.length ||
        !recipe.requiredInputs.includes(recipe.entrypoint)
      )
        throw Error('ACCEPTANCE_INPUT_SET_INVALID');
      initialExecutables[test] = identity(recipe.executable);
      for (const path of recipe.requiredInputs)
        initialInputs[path] ??= inputIdentity(root, path);
    }
  } catch (error) {
    failures.push('ACCEPTANCE_GROUP_SNAPSHOT_FAILED');
    failures.push(
      error instanceof Error ? error.message : 'ACCEPTANCE_SNAPSHOT_ERROR',
    );
    return result('NOT_RUN');
  }
  for (const [test, acceptanceIds] of tests) {
    const recipe = selected.get(test)!;
    try {
      for (const path of recipe.requiredInputs) {
        const current = inputIdentity(root, path);
        if (
          current.file !== initialInputs[path].file ||
          current.sha256 !== initialInputs[path].sha256
        )
          throw Error('Changed group input');
      }
      const executable = identity(recipe.executable);
      if (
        executable.file !== initialExecutables[test].file ||
        executable.sha256 !== initialExecutables[test].sha256
      )
        throw Error('Changed group executable');
    } catch {
      failures.push(`ACCEPTANCE_INPUT_REVISION_CHANGED:${test}`);
      break;
    }
    const execution = executeCapabilityEvidence({
      ...recipe,
      root,
    });
    runs.push({ test, acceptanceIds, execution, finalBinding: null });
    if (execution.state !== 'EXECUTED')
      failures.push(`ACCEPTANCE_EXECUTION_REJECTED:${test}`);
    else if (
      execution.executableHash !== initialExecutables[test].sha256 ||
      execution.executable !== initialExecutables[test].file ||
      recipe.requiredInputs.some(
        (path) => execution.inputs[path] !== initialInputs[path].sha256,
      )
    )
      failures.push(`ACCEPTANCE_INPUT_REVISION_CHANGED:${test}`);
  }
  // Per-child checks alone miss a later test changing an earlier test's inputs.
  for (const run of runs) {
    const receipt = run.execution;
    if (receipt.state !== 'EXECUTED') continue;
    const recipe = selected.get(run.test)!;
    run.finalBinding = verifyCapabilityEvidenceRevision(options.root, {
      report: receipt.report!,
      sha256: receipt.binding!.reportHash!,
      outcomeField: recipe.outcomeField,
      hashField: recipe.hashField,
      requiredInputs: recipe.requiredInputs,
    });
    if (run.finalBinding.state !== 'MATCHED')
      failures.push(`ACCEPTANCE_REVISION_CHANGED:${run.test}`);
    try {
      const executable = realpathSync(recipe.executable);
      const stat = statSync(executable);
      if (!stat.isFile() || stat.size > 256 * 1024 * 1024)
        throw new Error('Executable unavailable');
      const bytes = readFileSync(executable);
      if (
        bytes.length > 256 * 1024 * 1024 ||
        executable !== receipt.executable ||
        createHash('sha256').update(bytes).digest('hex') !==
          receipt.executableHash
      )
        throw new Error('Executable changed');
    } catch {
      failures.push(`ACCEPTANCE_EXECUTABLE_CHANGED:${run.test}`);
    }
  }
  // Report hashes alone cannot detect a later recipe redirecting an earlier
  // input junction to a different file containing the same bytes. Preserve the
  // group-start canonical identity as well as the per-report content binding.
  for (const [path, initial] of Object.entries(initialInputs)) {
    try {
      if (realpathSync(join(root, path)) !== initial.file)
        failures.push(`ACCEPTANCE_INPUT_IDENTITY_CHANGED:${path}`);
    } catch {
      failures.push(`ACCEPTANCE_INPUT_IDENTITY_CHANGED:${path}`);
    }
  }
  return result(failures.length ? 'FAIL' : 'PASS');
}
