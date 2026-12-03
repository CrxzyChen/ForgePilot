import { ProjectError } from '../contracts/project.ts';

export type CapabilityContract = {
  version: 'capability-contract/1' | 'capability-contract/2';
  backend: 'game-runtime';
  implementation: 'partial' | 'complete';
  sdk: string[];
  limits: Record<string, number | string>;
  costs: Array<{
    operation: string;
    model: string;
    counters: string[];
    counterStatus?: 'AVAILABLE' | 'NOT_IMPLEMENTED';
  }>;
  diagnostics: string[];
  acceptance: Array<{ id: string; scenario: string; test: string }>;
};
type Candidate = {
  schemaId?: unknown;
  semanticCommands?: unknown;
  tests?: unknown;
  migrationVersion?: unknown;
  buildMetadata?: unknown;
  contract?: CapabilityContract;
};
export type CapabilityAdmission = {
  version: 'capability-admission/1';
  declaration: 'INCOMPLETE' | 'READY';
  qualification: 'NOT_EVALUATED';
  missing: string[];
  references: 'NOT_CHECKED' | 'RESOLVED' | 'UNRESOLVED';
  referenceScope?: 'bundled-runtime';
};
/** Supplied by trusted engine composition/build validation, never project input. */
export type CapabilityReferences = {
  scope?: 'bundled-runtime';
  schemas: ReadonlySet<string>;
  commands: ReadonlySet<string>;
  tests: ReadonlySet<string>;
  /** Installed operation names, not project selection or execution qualification. */
  sdk?: ReadonlyMap<CapabilityContract['backend'], ReadonlySet<string>>;
};
const text = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0;
const list = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length > 0 &&
  v.every(text) &&
  new Set(v).size === v.length;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Definition admission is a metadata gate, never a substitute for executing gates. */
export function admitCapability(
  candidate: Candidate,
  resources?: CapabilityReferences,
): CapabilityAdmission {
  const missing: string[] = [];
  if (!text(candidate.schemaId)) missing.push('schemaId');
  if (!list(candidate.semanticCommands)) missing.push('semanticCommands');
  if (!list(candidate.tests)) missing.push('tests');
  if (!text(candidate.migrationVersion)) missing.push('migrationVersion');
  if (
    !record(candidate.buildMetadata) ||
    !Object.keys(candidate.buildMetadata).length
  )
    missing.push('buildMetadata');
  const contract = candidate.contract;
  if (!contract) missing.push('contract');
  else {
    if (
      !['capability-contract/1', 'capability-contract/2'].includes(
        contract.version,
      )
    )
      missing.push('contract.version');
    if (!['game-runtime'].includes(contract.backend))
      missing.push('contract.backend');
    if (!['partial', 'complete'].includes(contract.implementation))
      missing.push('contract.implementation');
    if (!list(contract.sdk)) missing.push('contract.sdk');
    if (
      !record(contract.limits) ||
      !Object.keys(contract.limits).length ||
      Object.values(contract.limits).some(
        (v) =>
          !(text(v) || (typeof v === 'number' && Number.isFinite(v) && v >= 0)),
      )
    )
      missing.push('contract.limits');
    if (!list(contract.diagnostics)) missing.push('contract.diagnostics');
    if (
      !Array.isArray(contract.costs) ||
      !contract.costs.length ||
      contract.costs.some(
        (c) =>
          !c ||
          !text(c.operation) ||
          !text(c.model) ||
          !(contract.version === 'capability-contract/2' &&
          c.counterStatus === 'NOT_IMPLEMENTED'
            ? Array.isArray(c.counters) && c.counters.length === 0
            : list(c.counters) &&
              (contract.version !== 'capability-contract/2' ||
                c.counterStatus === 'AVAILABLE')) ||
          !Array.isArray(contract.sdk) ||
          !contract.sdk.includes(c.operation),
      ) ||
      (Array.isArray(contract.sdk) &&
        contract.sdk.some(
          (op) => !contract.costs.some((c) => c?.operation === op),
        ))
    )
      missing.push('contract.costs');
    if (
      contract.version === 'capability-contract/2' &&
      Array.isArray(contract.costs)
    )
      for (const cost of contract.costs)
        if (cost?.counterStatus === 'NOT_IMPLEMENTED')
          missing.push(`counter:${cost.operation}:NOT_IMPLEMENTED`);
    if (
      !Array.isArray(contract.acceptance) ||
      !contract.acceptance.length ||
      contract.acceptance.some(
        (a) =>
          !a ||
          !text(a.id) ||
          !text(a.scenario) ||
          !text(a.test) ||
          !Array.isArray(candidate.tests) ||
          !candidate.tests.includes(a.test),
      ) ||
      new Set(contract.acceptance.map((a) => a?.id)).size !==
        contract.acceptance.length
    )
      missing.push('contract.acceptance');
  }
  const unresolved: string[] = [];
  if (resources) {
    if (text(candidate.schemaId) && !resources.schemas.has(candidate.schemaId))
      unresolved.push('schemaId:unresolved');
    if (Array.isArray(candidate.semanticCommands))
      for (const command of candidate.semanticCommands)
        if (text(command) && !resources.commands.has(command))
          unresolved.push(`command:${command}`);
    if (Array.isArray(candidate.tests))
      for (const test of candidate.tests)
        if (text(test) && !resources.tests.has(test))
          unresolved.push(`test:${test}`);
    if (contract && Array.isArray(contract.sdk)) {
      const installed = resources.sdk?.get(contract.backend);
      if (!installed)
        unresolved.push(`sdk:${contract.backend}:catalog-unavailable`);
      for (const operation of contract.sdk)
        if (text(operation) && !installed?.has(operation))
          unresolved.push(`sdk:${contract.backend}:${operation}`);
    }
  }
  if (contract?.implementation === 'complete' && !resources)
    missing.push('referenceCatalog');
  missing.push(...unresolved);
  if (contract?.implementation === 'complete' && missing.length)
    throw new ProjectError(
      'CAPABILITY_REGISTRATION_INCOMPLETE',
      'A complete capability requires its schema, commands, SDK, costs, limits, diagnostics, acceptance and build contract.',
      { missing },
    );
  return {
    version: 'capability-admission/1',
    declaration: missing.length ? 'INCOMPLETE' : 'READY',
    qualification: 'NOT_EVALUATED',
    missing,
    ...(resources?.scope ? { referenceScope: resources.scope } : {}),
    references: resources
      ? unresolved.length
        ? 'UNRESOLVED'
        : 'RESOLVED'
      : 'NOT_CHECKED',
  };
}
