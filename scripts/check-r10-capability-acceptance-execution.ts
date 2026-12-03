import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { executeCapabilityAcceptance, type CapabilityAcceptanceRecipe } from '../studio/capabilities/capability-acceptance-execution.ts';
import type { CapabilityContract } from '../studio/capabilities/capability-admission.ts';

const base = resolve('artifacts/r10-capability-acceptance-execution-v3');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'engine');
mkdirSync(root);
writeFileSync(join(root, 'input.json'), '{}');
writeFileSync(
  join(root, 'producer.mjs'),
  `
import {readFileSync,writeFileSync,appendFileSync,unlinkSync,symlinkSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
appendFileSync('calls.txt','run\\n');
const mode=process.argv[2];
if(mode==='mutate-earlier') writeFileSync('input.json','changed');
if(mode==='mutate-future') writeFileSync('future.json','changed');
if(mode==='mutate-report') appendFileSync(readFileSync('last-report.txt','utf8'),' ');
if(mode==='redirect-link') {unlinkSync('linked');symlinkSync(resolve('target-b'),'linked','junction');}
const inputs=mode==='redirect-link'||mode==='mutate-earlier'?['producer.mjs']:mode==='read-linked'?['producer.mjs','linked/input.json']:mode==='read-future'?['producer.mjs','future.json']:['producer.mjs','input.json'];
const hashes=Object.fromEntries(inputs.map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
writeFileSync(process.env.CAPABILITY_EVIDENCE_REPORT,JSON.stringify({status:mode==='fail'?'FAIL':'PASS',executionId:process.env.CAPABILITY_EVIDENCE_EXECUTION_ID,hashes}));
writeFileSync('last-report.txt',process.env.CAPABILITY_EVIDENCE_REPORT);
`,
);
const contract: CapabilityContract = {
  version: 'capability-contract/1',
  backend: 'game-runtime',
  implementation: 'complete',
  sdk: ['ctx.readField'],
  limits: { calls: 1 },
  costs: [
    { operation: 'ctx.readField', model: 'fixture', counters: ['calls'] },
  ],
  diagnostics: ['FIXTURE'],
  acceptance: [
    { id: 'first', scenario: 'fixture A', test: 'check:first' },
    { id: 'same-producer', scenario: 'fixture B', test: 'check:first' },
    { id: 'second', scenario: 'fixture C', test: 'check:second' },
  ],
};
const candidate = {
  schemaId: 'fixture/1',
  semanticCommands: ['fixture'],
  tests: ['check:first', 'check:second'],
  migrationVersion: '1',
  buildMetadata: { fixture: true },
  contract,
};
const references = {
  schemas: new Set(['fixture/1']),
  commands: new Set(['fixture']),
  tests: new Set(candidate.tests),
  sdk: new Map([['game-runtime' as const, new Set(['ctx.readField'])]]),
};
const recipe: CapabilityAcceptanceRecipe = {
  backend: 'game-runtime',
  executable: process.execPath,
  entrypoint: 'producer.mjs',
  requiredInputs: ['producer.mjs', 'input.json'],
  outcomeField: 'status',
  hashField: 'hashes',
  timeoutMs: 5000,
};
const recipes = new Map(candidate.tests.map((test) => [test, recipe]));
assert.throws(
  () =>
    executeCapabilityAcceptance(
      { ...candidate, schemaId: 'missing/1' },
      references,
      { root, recipes },
    ),
  { code: 'CAPABILITY_REGISTRATION_INCOMPLETE' },
);
const cases: Record<
  string,
  ReturnType<typeof executeCapabilityAcceptance>
> = {};
cases.incomplete = executeCapabilityAcceptance(
  {
    ...candidate,
    contract: { ...contract, implementation: 'partial', sdk: [] },
  },
  references,
  { root, recipes },
);
assert.equal(cases.incomplete.state, 'NOT_RUN');
assert.equal(cases.incomplete.runs.length, 0);
cases.missing = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([['check:first', recipe]]),
});
assert.equal(cases.missing.state, 'NOT_RUN');
assert.deepEqual(cases.missing.failures, [
  'ACCEPTANCE_RECIPE_MISSING:check:second',
]);
assert.equal(cases.missing.runs.length, 0);
cases.backend = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', recipe],
    ['check:second', { ...recipe, backend: 'legacy-v1' }],
  ]),
});
assert.equal(cases.backend.state, 'NOT_RUN');
assert.deepEqual(cases.backend.failures, [
  'ACCEPTANCE_BACKEND_MISMATCH:check:second',
]);
assert.equal(cases.backend.runs.length, 0);
cases.pass = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes,
});
assert.equal(cases.pass.state, 'PASS', JSON.stringify(cases.pass));
assert.equal(cases.pass.version, 'capability-acceptance-execution/2');
assert.equal(
  cases.pass.initialInputs['input.json'].sha256,
  createHash('sha256')
    .update(readFileSync(join(root, 'input.json')))
    .digest('hex'),
);
assert.equal(
  cases.pass.initialExecutables['check:first'].sha256,
  cases.pass.runs[0].execution.executableHash,
);
assert.equal(cases.pass.qualification, 'NOT_EVALUATED');
assert.deepEqual(
  cases.pass.runs.map((r) => r.acceptanceIds),
  [['first', 'same-producer'], ['second']],
);
assert.equal(readFileSync(join(root, 'calls.txt'), 'utf8'), 'run\nrun\n');
cases.failed = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', recipe],
    ['check:second', { ...recipe, args: ['fail'] }],
  ]),
});
assert.equal(cases.failed.state, 'FAIL');
assert(
  cases.failed.failures.includes('ACCEPTANCE_EXECUTION_REJECTED:check:second'),
);
cases.laterMutation = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', recipe],
    [
      'check:second',
      { ...recipe, args: ['mutate-earlier'], requiredInputs: ['producer.mjs'] },
    ],
  ]),
});
assert(cases.laterMutation.runs.every((r) => r.execution.state === 'EXECUTED'));
assert.equal(cases.laterMutation.state, 'FAIL');
assert.deepEqual(cases.laterMutation.failures, [
  'ACCEPTANCE_REVISION_CHANGED:check:first',
]);
cases.laterReportMutation = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', recipe],
    ['check:second', { ...recipe, args: ['mutate-report'] }],
  ]),
});
assert(
  cases.laterReportMutation.runs.every((r) => r.execution.state === 'EXECUTED'),
);
assert.equal(cases.laterReportMutation.state, 'FAIL');
assert.deepEqual(cases.laterReportMutation.failures, [
  'ACCEPTANCE_REVISION_CHANGED:check:first',
]);

// Real installed discovery behavior, scoped to metadata validation rather than
// qualifying the ctx.readField implementation or a complete builtin capability.
writeFileSync(join(root, 'future.json'), '{}');
cases.futureMutation = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', { ...recipe, args: ['mutate-future'] }],
    [
      'check:second',
      {
        ...recipe,
        args: ['read-future'],
        requiredInputs: ['producer.mjs', 'future.json'],
      },
    ],
  ]),
});
writeFileSync(
  join(output, 'future-input-probe.json'),
  JSON.stringify(cases.futureMutation, null, 2),
);
assert.equal(cases.futureMutation.state, 'FAIL');
assert.equal(cases.futureMutation.runs.length, 1);
assert(
  cases.futureMutation.failures.includes(
    'ACCEPTANCE_INPUT_REVISION_CHANGED:check:second',
  ),
);
const callsBeforeMissing = readFileSync(join(root, 'calls.txt'), 'utf8');
cases.missingFutureInput = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', recipe],
    [
      'check:second',
      { ...recipe, requiredInputs: ['producer.mjs', 'missing.json'] },
    ],
  ]),
});
assert.equal(cases.missingFutureInput.state, 'NOT_RUN');
assert.equal(cases.missingFutureInput.runs.length, 0);
assert.equal(readFileSync(join(root, 'calls.txt'), 'utf8'), callsBeforeMissing);
for (const [name, second] of [
  [
    'escapedInput',
    { ...recipe, requiredInputs: ['producer.mjs', '../outside.json'] },
  ],
  ['missingExecutable', { ...recipe, executable: join(root, 'missing.exe') }],
  ['missingEntrypoint', { ...recipe, requiredInputs: ['input.json'] }],
] as const) {
  cases[name] = executeCapabilityAcceptance(candidate, references, {
    root,
    recipes: new Map([
      ['check:first', recipe],
      ['check:second', second],
    ]),
  });
  assert.equal(cases[name].state, 'NOT_RUN');
  assert.equal(cases[name].runs.length, 0);
  assert.equal(
    readFileSync(join(root, 'calls.txt'), 'utf8'),
    callsBeforeMissing,
  );
}

for (const name of ['target-a', 'target-b']) {
  mkdirSync(join(root, name));
  writeFileSync(join(root, name, 'input.json'), 'identical');
}
symlinkSync(join(root, 'target-a'), join(root, 'linked'), 'junction');
const linkedRecipe = {
  ...recipe,
  args: ['read-linked'],
  requiredInputs: ['producer.mjs', 'linked/input.json'],
};
cases.stableLink = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', linkedRecipe],
    ['check:second', recipe],
  ]),
});
assert.equal(cases.stableLink.state, 'PASS');
cases.redirectedLink = executeCapabilityAcceptance(candidate, references, {
  root,
  recipes: new Map([
    ['check:first', linkedRecipe],
    [
      'check:second',
      { ...recipe, args: ['redirect-link'], requiredInputs: ['producer.mjs'] },
    ],
  ]),
});
writeFileSync(
  join(output, 'redirected-link-probe.json'),
  JSON.stringify(cases.redirectedLink, null, 2),
);
assert(
  cases.redirectedLink.runs.every((r) => r.execution.state === 'EXECUTED'),
);
assert.equal(cases.redirectedLink.state, 'FAIL');
assert(
  cases.redirectedLink.failures.includes(
    'ACCEPTANCE_INPUT_IDENTITY_CHANGED:linked/input.json',
  ),
);

const realRecipe: CapabilityAcceptanceRecipe = {
  backend: 'game-runtime',
  executable: process.execPath,
  entrypoint: 'scripts/check-r10-native-sdk-description.ts',
  requiredInputs: [
    'studio/capabilities/game-sdk-description.ts',
    'studio/capabilities/runtime-support.ts',
    'studio/workspace/studio-command-registry.ts',
    'studio/server/engine-mcp-server.ts',
    'schemas/game-sdk-description.schema.json',
    'scripts/check-r10-native-sdk-description.ts',
    'docs/testing/R10-NATIVE-SDK-DESCRIPTION-v2.json',
    'sdk/game-sdk/game-sdk.d.ts',
    'package.json',
  ],
  outcomeField: 'status',
  hashField: 'hashes',
  timeoutMs: 60000,
};
const realCandidate = {
  ...candidate,
  tests: ['check:sdk-discovery'],
  contract: {
    ...contract,
    implementation: 'partial' as const,
    acceptance: [
      {
        id: 'sdk-discovery',
        scenario: 'SDK metadata, MCP parity and isolated bundle',
        test: 'check:sdk-discovery',
      },
    ],
  },
};
const real = executeCapabilityAcceptance(
  realCandidate,
  { ...references, tests: new Set(realCandidate.tests) },
  {
    root: resolve('.'),
    recipes: new Map([['check:sdk-discovery', realRecipe]]),
  },
);
writeFileSync(
  join(output, 'real-execution.json'),
  JSON.stringify(real, null, 2),
);
assert.equal(real.state, 'PASS', JSON.stringify(real));
assert.equal(real.qualification, 'NOT_EVALUATED');
assert.equal(
  JSON.parse(readFileSync(resolve(real.runs[0].execution.report!), 'utf8'))
    .qualification,
  'NOT_RUN',
);
const files = [
  'studio/capabilities/capability-acceptance-execution.ts',
  'studio/capabilities/capability-admission.ts',
  'studio/capabilities/capability-evidence-execution.ts',
  'studio/capabilities/capability-evidence-revision.ts',
  'scripts/check-r10-capability-acceptance-execution.ts',
  'docs/testing/R10-CAPABILITY-ACCEPTANCE-EXECUTION-v1.json',
  'docs/testing/R10-CAPABILITY-ACCEPTANCE-EXECUTION-v2.json',
  'docs/testing/R10-CAPABILITY-ACCEPTANCE-EXECUTION-v3.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      cases,
      realExecution: 'real-execution.json',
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
console.log('PASS capability acceptance execution', output);
