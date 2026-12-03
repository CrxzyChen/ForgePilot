import assert from 'node:assert/strict';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { admitCapability, type CapabilityContract } from '../studio/capabilities/capability-admission.ts';
import { capabilitiesFor } from '../studio/capabilities/capability-registry.ts';

const base = capabilitiesFor(['2d'])[0]!;
const contract: CapabilityContract = {
  version: 'capability-contract/1',
  backend: 'game-runtime',
  implementation: 'complete',
  sdk: ['fixture.read'],
  limits: { maxItems: 256 },
  costs: [
    {
      operation: 'fixture.read',
      model: 'O(requested items)',
      counters: ['fixture.items'],
    },
  ],
  diagnostics: ['FIXTURE_LIMIT'],
  acceptance: [
    {
      id: 'fixture:read',
      scenario: 'Read values and reject an excessive request.',
      test: base.tests[0]!,
    },
  ],
};
const candidate = { ...base, contract };
const resources = {
  schemas: new Set([base.schemaId]),
  commands: new Set(base.semanticCommands),
  tests: new Set(base.tests),
  sdk: new Map([['game-runtime' as const, new Set(['fixture.read'])]]),
};
assert.throws(() => admitCapability(candidate), {
  code: 'CAPABILITY_REGISTRATION_INCOMPLETE',
});
const schema = JSON.parse(
  readFileSync('schemas/capability-contract.schema.json', 'utf8'),
);
const ajv = new Ajv2020({ strict: false, allErrors: true });
const validate = ajv.compile(schema);
assert(validate(contract), JSON.stringify(validate.errors));
const validateAdmission = ajv.getSchema(
  'aigame://schemas/capability-contract/1#/$defs/admission',
)!;
assert(validateAdmission(admitCapability(candidate, resources)));
assert.deepEqual(admitCapability(candidate, resources), {
  version: 'capability-admission/1',
  declaration: 'READY',
  qualification: 'NOT_EVALUATED',
  missing: [],
  references: 'RESOLVED',
});
const failures: string[] = [];
function rejected(name: string, mutate: (value: typeof candidate) => void) {
  const value = structuredClone(candidate);
  mutate(value);
  assert.throws(() => admitCapability(value, resources), {
    code: 'CAPABILITY_REGISTRATION_INCOMPLETE',
  });
  value.contract.implementation = 'partial';
  const partial = admitCapability(value, resources);
  assert.equal(partial.declaration, 'INCOMPLETE');
  assert.equal(partial.qualification, 'NOT_EVALUATED');
  assert(partial.missing.length);
  failures.push(name);
}
rejected('missing schema', (v) => {
  v.schemaId = '';
});
rejected('missing commands', (v) => {
  v.semanticCommands = [];
});
rejected('missing tests', (v) => {
  v.tests = [];
});
rejected('missing version', (v) => {
  v.migrationVersion = '';
});
rejected('missing build metadata', (v) => {
  v.buildMetadata = {};
});
rejected('missing SDK', (v) => {
  v.contract.sdk = [];
});
rejected('missing limits', (v) => {
  v.contract.limits = {};
});
rejected('nonfinite budget', (v) => {
  v.contract.limits = { maxItems: Infinity };
});
rejected('missing cost', (v) => {
  v.contract.costs = [];
});
rejected('uncovered SDK cost', (v) => {
  v.contract.sdk.push('fixture.write');
});
rejected('unknown cost operation', (v) => {
  v.contract.costs[0]!.operation = 'unknown';
});
rejected('missing counters', (v) => {
  v.contract.costs[0]!.counters = [];
});
rejected('missing diagnostics', (v) => {
  v.contract.diagnostics = [];
});
rejected('missing acceptance', (v) => {
  v.contract.acceptance = [];
});
rejected('unknown acceptance test', (v) => {
  v.contract.acceptance[0]!.test = 'unknown';
});
rejected('missing vertical scenario', (v) => {
  v.contract.acceptance[0]!.scenario = '';
});
rejected('duplicate acceptance id', (v) => {
  v.contract.acceptance.push({ ...v.contract.acceptance[0]! });
});
const existing = capabilitiesFor(['core', '2d', '3d', 'ui']);
for (const capability of existing)
  assert(
    validateAdmission(capability.admission),
    JSON.stringify(validateAdmission.errors),
  );
assert(
  existing.every(
    (c) =>
      c.admission!.declaration === 'INCOMPLETE' &&
      c.admission!.missing.includes('contract'),
  ),
);
assert(existing.every((c) => c.admission!.qualification === 'NOT_EVALUATED'));
const dir = resolve('artifacts/r10-capability-admission-v1');
mkdirSync(dir, { recursive: true });
const output = mkdtempSync(join(dir, 'run-'));
const files = [
  'schemas/capability-contract.schema.json',
  'studio/capabilities/capability-admission.ts',
  'studio/capabilities/capability-registry.ts',
  'scripts/check-r10-capability-admission.ts',
  'docs/testing/R10-CAPABILITY-ADMISSION-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Synthetic declaration admission, not proof of fixture implementation or performance',
      failuresRejected: failures,
      installed: existing.map((c) => ({ id: c.id, admission: c.admission })),
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS capability admission', output);
