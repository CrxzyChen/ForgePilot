import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { executeCapabilityEvidence } from '../studio/capabilities/capability-evidence-execution.ts';

const base = resolve('artifacts/r10-evidence-execution-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'engine');
mkdirSync(root);
const hash = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
writeFileSync(join(root, 'input.json'), '{"objects":512}');
writeFileSync(
  join(root, 'producer.mjs'),
  `
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const mode=process.argv[2];
if(mode==='replay') {copyFileSync(process.argv[3],process.env.CAPABILITY_EVIDENCE_REPORT);process.exit(0);}
if(mode==='timeout') await new Promise(r=>setTimeout(r,10000));
if(mode==='mutate') writeFileSync('input.json','changed');
if(mode==='missing') process.exit(0);
const hashes=Object.fromEntries(['producer.mjs','input.json'].map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]));
if(mode==='omit') delete hashes['input.json'];
const executionId=mode==='wrong-id'?'historical-run':mode==='missing-id'?undefined:process.env.CAPABILITY_EVIDENCE_EXECUTION_ID;
writeFileSync(process.env.CAPABILITY_EVIDENCE_REPORT,JSON.stringify({status:mode==='fail'?'FAIL':'PASS',executionId,qualification:'NOT_RUN',hashes}));
if(mode==='exit') process.exit(7);
`,
);
const options = {
  root,
  executable: process.execPath,
  entrypoint: 'producer.mjs',
  requiredInputs: ['producer.mjs', 'input.json'],
  outcomeField: 'status' as const,
  hashField: 'hashes' as const,
  timeoutMs: 5000,
};
const first = executeCapabilityEvidence(options);
assert.equal(first.state, 'EXECUTED', JSON.stringify(first));
assert.equal(first.binding?.state, 'MATCHED');
assert.equal(first.executableHash, hash(readFileSync(process.execPath)));
assert.equal(first.qualification, 'NOT_EVALUATED');
const second = executeCapabilityEvidence(options);
assert.equal(second.state, 'EXECUTED');
assert.notEqual(first.id, second.id);
assert.notEqual(first.report, second.report);
for (const receipt of [first, second]) {
  assert.equal(receipt.version, 'capability-evidence-execution/2');
  assert.equal(
    JSON.parse(readFileSync(resolve(root, receipt.report!), 'utf8'))
      .executionId,
    receipt.id,
  );
}
const rejected = [];
for (const mode of [
  'exit',
  'timeout',
  'missing',
  'mutate',
  'omit',
  'fail',
  'wrong-id',
  'missing-id',
  'replay',
]) {
  const result = executeCapabilityEvidence({
    ...options,
    args: mode === 'replay' ? [mode, resolve(root, first.report!)] : [mode],
    timeoutMs: mode === 'timeout' ? 300 : 5000,
  });
  assert.equal(result.state, 'REJECTED', mode);
  if (mode === 'exit') {
    assert.equal(result.exitCode, 7);
    assert.equal(result.binding?.state, 'MATCHED');
  }
  if (mode === 'mutate') {
    assert(result.failures.includes('EVIDENCE_INPUT_CHANGED:input.json'));
    // The child correctly hashes its changed input; post-run report integrity alone passes.
    assert.equal(result.binding?.state, 'MATCHED');
  }
  if (mode === 'timeout') assert(result.processError);
  if (['wrong-id', 'missing-id', 'replay'].includes(mode)) {
    assert.equal(result.exitCode, 0);
    assert.equal(result.binding?.state, 'MATCHED');
    assert(result.failures.includes('EVIDENCE_EXECUTION_ID_MISMATCH'));
  }
  rejected.push({ mode, result });
  writeFileSync(join(root, 'input.json'), '{"objects":512}');
}
for (const override of [
  { requiredInputs: ['input.json'] },
  { requiredInputs: ['producer.mjs', '../escape'] },
  { timeoutMs: 0 },
]) {
  const result = executeCapabilityEvidence({ ...options, ...override });
  assert.equal(result.state, 'REJECTED');
  assert.equal(result.report, null);
  assert.equal(result.exitCode, null);
  rejected.push({ mode: 'precheck', result });
}
const real = executeCapabilityEvidence({
  root: resolve('.'),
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
});
writeFileSync(join(output, 'execution.json'), JSON.stringify(real, null, 2));
assert.equal(real.state, 'EXECUTED', JSON.stringify(real));
assert.equal(
  JSON.parse(readFileSync(resolve(real.report!), 'utf8')).executionId,
  real.id,
);
assert.equal(
  JSON.parse(readFileSync(resolve(real.report!), 'utf8')).qualification,
  'NOT_RUN',
);
const files = [
  'studio/capabilities/capability-evidence-execution.ts',
  'studio/capabilities/capability-evidence-revision.ts',
  'scripts/check-r10-evidence-execution.ts',
  'scripts/check-r10-native-sdk-description.ts',
  'docs/testing/R10-EVIDENCE-EXECUTION-v2.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      first,
      second,
      rejected,
      execution: 'execution.json',
      hashes: Object.fromEntries(files.map((p) => [p, hash(readFileSync(p))])),
    },
    null,
    2,
  ),
);
console.log('PASS host-observed capability execution', output);
