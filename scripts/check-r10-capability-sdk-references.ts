import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { admitCapability, type CapabilityContract } from '../studio/capabilities/capability-admission.ts';
import { bundledCapabilityReferences } from '../studio/capabilities/capability-runtime-catalog.ts';
import { capabilitiesFor } from '../studio/capabilities/capability-registry.ts';
import { STUDIO_COMMANDS } from '../studio/workspace/studio-command-registry.ts';

const base = resolve('artifacts/r10-capability-sdk-references-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const capability = capabilitiesFor(['core'])[0]!;
const contract: CapabilityContract = {
  version: 'capability-contract/1',
  backend: 'game-runtime',
  implementation: 'complete',
  sdk: ['invented.read'],
  limits: { fixtureItems: 1 },
  costs: [
    {
      operation: 'invented.read',
      model: 'Synthetic test only',
      counters: ['fixture.reads'],
    },
  ],
  diagnostics: ['FIXTURE_ERROR'],
  acceptance: [
    {
      id: 'fixture',
      scenario: 'Synthetic declaration admission only',
      test: capability.tests[0]!,
    },
  ],
};
// Supply test names only to isolate SDK-reference admission; these are not installed tests.
const resources = {
  ...bundledCapabilityReferences(STUDIO_COMMANDS),
  tests: new Set(capability.tests),
};
const candidate = { ...capability, contract };
const cases: string[] = [];
function rejected(name: string, value = candidate, refs = resources) {
  assert.throws(
    () => admitCapability(value, refs),
    { code: 'CAPABILITY_REGISTRATION_INCOMPLETE' },
    name,
  );
  const partial = admitCapability(
    { ...value, contract: { ...value.contract, implementation: 'partial' } },
    refs,
  );
  assert.equal(partial.references, 'UNRESOLVED');
  assert(partial.missing.some((p) => p.startsWith('sdk:')));
  cases.push(name);
}
try {
  rejected('invented operation');
  candidate.contract.sdk = ['ctx.readField'];
  candidate.contract.costs[0]!.operation = 'ctx.readField';
  assert.equal(admitCapability(candidate, resources).declaration, 'READY');
  assert.equal(
    admitCapability(candidate, resources).qualification,
    'NOT_EVALUATED',
  );
  rejected('backend mismatch', {
    ...candidate,
    contract: { ...candidate.contract, backend: 'legacy-v1' },
  });
  const { sdk: _sdk, ...withoutSdk } = resources;
  rejected('missing host SDK catalog', candidate, withoutSdk);
  rejected('legacy method on native backend', {
    ...candidate,
    contract: {
      ...candidate.contract,
      sdk: ['spawnPrefab'],
      costs: [
        { operation: 'spawnPrefab', model: 'Fixture', counters: ['fixture'] },
      ],
    },
  });
  const files = [
    'studio/capabilities/capability-admission.ts',
    'studio/capabilities/capability-runtime-catalog.ts',
    'studio/capabilities/game-sdk-description.ts',
    'scripts/check-r10-capability-sdk-references.ts',
    'docs/testing/R10-CAPABILITY-SDK-REFERENCES-v1.json',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        cases,
        scope:
          'SDK name resolution only; synthetic test references do not certify a capability',
        hashes: Object.fromEntries(
          files.map((p) => [
            p,
            createHash('sha256').update(readFileSync(p)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log('PASS capability SDK references', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify({ status: 'FAIL', cases, error: String(error) }, null, 2),
  );
  console.error(output);
  throw error;
}
