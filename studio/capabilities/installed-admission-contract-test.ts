import { admitCapability, type CapabilityReferences } from './capability-admission.ts';
import { capabilitiesFor } from './capability-registry.ts';
import { bundledCapabilitySchemaIds, validateCapabilityDescriptor } from './capability-schema-validator.ts';
import { gameSdkOperationNames } from '../../sdk/game-sdk/description.ts';
import { ProjectError } from '../contracts/project.ts';

/** Synthetic reference catalogs exercise admission policy, not installed capability completeness. */
export function testInstalledAdmissionContract() {
  const cases: Array<{ id: string; details: unknown }> = [];
  const diagnostics: Array<{
    code: string;
    severity: 'error';
    message: string;
  }> = [];
  const check = (ok: boolean, message: string) => {
    if (!ok) throw new ProjectError('ADMISSION_CONTRACT_TEST_FAILED', message);
  };
  const reject = (action: () => void, code: string) => {
    let actual: unknown;
    try {
      action();
    } catch (error) {
      actual = error;
    }
    check(
      actual instanceof ProjectError && actual.code === code,
      `Expected ${code}`,
    );
  };
  try {
    const descriptors = capabilitiesFor(['2d', '3d', 'ui']);
    check(
      descriptors.length === 4,
      'Expected four bundled capability descriptors',
    );
    const sdk = new Set(gameSdkOperationNames());
    check(sdk.has('ctx.readField'), 'Missing installed readField declaration');
    for (const original of descriptors) {
      validateCapabilityDescriptor(original);
      const originalBytes = JSON.stringify(original);
      const candidate = structuredClone(original);
      candidate.tests = ['fixture:admission'];
      candidate.buildMetadata = { fixture: 'synthetic-admission-only' };
      candidate.contract = {
        version: 'capability-contract/2',
        backend: 'game-runtime',
        implementation: 'complete',
        sdk: ['ctx.readField'],
        limits: { maxRequests: 1 },
        costs: [
          {
            operation: 'ctx.readField',
            model: 'Fixture cost only',
            counters: ['fixture:read'],
            counterStatus: 'AVAILABLE',
          },
        ],
        diagnostics: ['fixture:diagnostic'],
        acceptance: [
          {
            id: 'fixture:slice',
            scenario: 'Admission fixture only',
            test: 'fixture:admission',
          },
        ],
      };
      delete candidate.admission;
      const refs: CapabilityReferences = {
        schemas: new Set(bundledCapabilitySchemaIds()),
        commands: new Set(candidate.semanticCommands),
        tests: new Set(candidate.tests),
        sdk: new Map([['game-runtime', sdk]]),
      };
      const run = (id: string, action: () => void) => {
        action();
        cases.push({
          id: `${candidate.id}:${id}`,
          details: { scope: 'synthetic admission candidate' },
        });
      };
      run('valid-definition-remains-unqualified', () => {
        validateCapabilityDescriptor(candidate);
        const result = admitCapability(candidate, refs);
        check(
          result.declaration === 'READY' &&
            result.references === 'RESOLVED' &&
            result.qualification === 'NOT_EVALUATED',
          'Definition admission must not qualify execution',
        );
      });
      for (const field of [
        'schemaId',
        'semanticCommands',
        'tests',
        'migrationVersion',
        'buildMetadata',
      ] as const) {
        run(`missing-${field}`, () => {
          const copy = structuredClone(candidate);
          delete (copy as Partial<typeof copy>)[field];
          reject(
            () => admitCapability(copy, refs),
            'CAPABILITY_REGISTRATION_INCOMPLETE',
          );
          reject(
            () => validateCapabilityDescriptor(copy),
            'CAPABILITY_DESCRIPTOR_INVALID',
          );
        });
      }
      for (const field of [
        'sdk',
        'costs',
        'diagnostics',
        'acceptance',
      ] as const) {
        run(`empty-${field}`, () => {
          const copy = structuredClone(candidate);
          copy.contract![field] = [];
          reject(
            () => admitCapability(copy, refs),
            'CAPABILITY_REGISTRATION_INCOMPLETE',
          );
        });
      }
      run('missing-reference-catalog', () =>
        reject(
          () => admitCapability(candidate),
          'CAPABILITY_REGISTRATION_INCOMPLETE',
        ),
      );
      for (const field of ['schemas', 'commands', 'tests'] as const) {
        run(`unresolved-${field}`, () =>
          reject(
            () =>
              admitCapability(candidate, {
                ...refs,
                [field]: new Set<string>(),
              }),
            'CAPABILITY_REGISTRATION_INCOMPLETE',
          ),
        );
      }
      run('unresolved-sdk', () =>
        reject(
          () => admitCapability(candidate, { ...refs, sdk: new Map() }),
          'CAPABILITY_REGISTRATION_INCOMPLETE',
        ),
      );
      run('missing-counter-not-ready', () => {
        const copy = structuredClone(candidate);
        copy.contract!.costs[0]!.counterStatus = 'NOT_IMPLEMENTED';
        copy.contract!.costs[0]!.counters = [];
        reject(
          () => admitCapability(copy, refs),
          'CAPABILITY_REGISTRATION_INCOMPLETE',
        );
        copy.contract!.implementation = 'partial';
        const result = admitCapability(copy, refs);
        check(
          result.declaration === 'INCOMPLETE' &&
            result.missing.includes('counter:ctx.readField:NOT_IMPLEMENTED'),
          'Missing counter must remain explicit',
        );
      });
      run('partial-unresolved-not-ready', () => {
        const copy = structuredClone(candidate);
        copy.contract!.implementation = 'partial';
        const result = admitCapability(copy, { ...refs, tests: new Set() });
        check(
          result.declaration === 'INCOMPLETE' &&
            result.references === 'UNRESOLVED' &&
            result.qualification === 'NOT_EVALUATED',
          'Unresolved partial definition must not appear ready',
        );
      });
      run('undeclared-acceptance-test', () => {
        const copy = structuredClone(candidate);
        copy.contract!.acceptance[0]!.test = 'fixture:missing';
        reject(
          () => admitCapability(copy, refs),
          'CAPABILITY_REGISTRATION_INCOMPLETE',
        );
      });
      run('descriptor-unknown-property', () =>
        reject(
          () =>
            validateCapabilityDescriptor({
              ...candidate,
              unknownCapabilityFlag: true,
            }),
          'CAPABILITY_DESCRIPTOR_INVALID',
        ),
      );
      run('source-descriptor-unchanged', () =>
        check(
          JSON.stringify(original) === originalBytes,
          'Fixture mutation escaped its clone',
        ),
      );
    }
  } catch (error) {
    diagnostics.push({
      code:
        error instanceof ProjectError
          ? error.code
          : 'ADMISSION_CONTRACT_TEST_FAILED',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return {
    version: 'installed-admission-contract-test-result/1',
    recipe: 'native:admission-contract/1',
    backend: 'game-runtime',
    status: diagnostics.length ? 'failed' : 'completed',
    qualification: 'NOT_EVALUATED',
    scope:
      'Four bundled descriptor schemas and synthetic admission candidates; not resolution of production commands/tests or gameplay/performance qualification.',
    cases,
    diagnostics,
  };
}
