import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
  symlinkSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { verifyCapabilityEvidenceRevision } from '../studio/capabilities/capability-evidence-revision.ts';

const base = resolve('artifacts/r10-evidence-revision-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'engine');
mkdirSync(root);
const hash = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const initial = {
  'source.ts': 'export const value=1;',
  'runtime.exe': 'fixture binary bytes',
  'fixture.json': '{"objects":512}',
};
for (const [path, content] of Object.entries(initial))
  writeFileSync(join(root, path), content);
const report = {
  status: 'PASS',
  qualification: 'NOT_RUN',
  hashes: Object.fromEntries(
    Object.entries(initial).map(([path, text]) => [path, hash(text)]),
  ),
};
const save = (value: unknown) => {
  const bytes = JSON.stringify(value);
  writeFileSync(join(root, 'result.json'), bytes);
  return hash(bytes);
};
const selection = {
  report: 'result.json',
  sha256: save(report),
  outcomeField: 'status' as const,
  hashField: 'hashes' as const,
  requiredInputs: Object.keys(initial),
};
const match = verifyCapabilityEvidenceRevision(root, selection);
assert.equal(match.state, 'MATCHED');
assert.equal(match.qualification, 'NOT_EVALUATED');
assert.equal(
  verifyCapabilityEvidenceRevision(root, {
    ...selection,
    requiredInputs: [...selection.requiredInputs].reverse(),
  }).inputRevision,
  match.inputRevision,
);
const rejected: string[] = [];
function reject(code: string, selected = selection) {
  const result = verifyCapabilityEvidenceRevision(root, selected);
  assert.equal(result.state, 'MISMATCHED');
  assert.equal(result.inputRevision, null);
  assert(
    result.mismatches.some((m) => m.code === code),
    JSON.stringify(result),
  );
  rejected.push(code);
}
for (const path of ['source.ts', 'runtime.exe', 'fixture.json']) {
  writeFileSync(join(root, path), 'changed');
  reject('EVIDENCE_INPUT_CHANGED');
  writeFileSync(join(root, path), initial[path as keyof typeof initial]);
}
unlinkSync(join(root, 'runtime.exe'));
reject('EVIDENCE_FILE_UNAVAILABLE');
writeFileSync(join(root, 'runtime.exe'), initial['runtime.exe']);
writeFileSync(join(root, 'result.json'), 'tampered');
reject('EVIDENCE_REPORT_CHANGED');
save(report);
for (const status of ['FAIL', 'NOT_RUN', 'NOT_IMPLEMENTED', 'SKIP']) {
  const sha256 = save({ ...report, status });
  reject('EVIDENCE_NOT_PASSED', { ...selection, sha256 });
}
const missing = structuredClone(report);
delete missing.hashes['runtime.exe'];
reject('EVIDENCE_INPUT_UNRECORDED', { ...selection, sha256: save(missing) });
save(report);
reject('EVIDENCE_INPUT_SET_INVALID', { ...selection, requiredInputs: [] });
reject('EVIDENCE_INPUT_SET_INVALID', {
  ...selection,
  requiredInputs: ['source.ts', 'source.ts'],
});
reject('EVIDENCE_PATH_INVALID', { ...selection, report: '../outside.json' });
const outside = join(output, 'outside');
mkdirSync(outside);
writeFileSync(join(outside, 'result.json'), JSON.stringify(report));
symlinkSync(outside, join(root, 'escape'), 'junction');
reject('EVIDENCE_PATH_ESCAPE', { ...selection, report: 'escape/result.json' });
const escapedReport = {
  ...report,
  hashes: { 'escape/result.json': hash(JSON.stringify(report)) },
};
reject('EVIDENCE_PATH_ESCAPE', {
  ...selection,
  sha256: save(escapedReport),
  requiredInputs: ['escape/result.json'],
});
save(report);
writeFileSync(join(root, 'result.json'), '{');
reject('EVIDENCE_REPORT_INVALID', { ...selection, sha256: hash('{') });
save(report);

// Actual producer run: host pins its emitted artifact; qualification remains NOT_RUN.
const child = spawnSync(
  process.execPath,
  ['scripts/check-r10-native-sdk-description.ts'],
  { cwd: resolve('.'), encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(output, 'producer.stdout.txt'), child.stdout ?? '');
writeFileSync(join(output, 'producer.stderr.txt'), child.stderr ?? '');
assert.equal(child.error, undefined);
assert.equal(child.status, 0, child.stderr);
const prefix = 'PASS native SDK discovery, MCP parity and isolated bundle ';
const line = child.stdout
  .split(/\r?\n/)
  .find((line) => line.startsWith(prefix));
assert(line);
const reportPath = relative(
  resolve('.'),
  join(line.slice(prefix.length), 'result.json'),
).replaceAll('\\', '/');
const requiredInputs = [
  'studio/capabilities/game-sdk-description.ts',
  'studio/capabilities/runtime-support.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/server/engine-mcp-server.ts',
  'schemas/game-sdk-description.schema.json',
  'scripts/check-r10-native-sdk-description.ts',
  'docs/testing/R10-NATIVE-SDK-DESCRIPTION-v2.json',
  'sdk/game-sdk/game-sdk.d.ts',
  'package.json',
];
const actualSelection = {
  report: reportPath,
  sha256: hash(readFileSync(reportPath)),
  outcomeField: 'status' as const,
  hashField: 'hashes' as const,
  requiredInputs,
};
const actual = verifyCapabilityEvidenceRevision(resolve('.'), actualSelection);
assert.equal(actual.state, 'MATCHED', JSON.stringify(actual));
assert.equal(
  JSON.parse(readFileSync(reportPath, 'utf8')).qualification,
  'NOT_RUN',
);
const files = [
  'studio/capabilities/capability-evidence-revision.ts',
  'scripts/check-r10-evidence-revision.ts',
  'docs/testing/R10-EVIDENCE-REVISION-BINDING-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      rejected,
      producerExitCode: child.status,
      selection: actualSelection,
      binding: actual,
      scope:
        'Explicit recorded input matching only; not a full transitive dependency closure or trusted execution attestation',
      hashes: Object.fromEntries(
        files.map((path) => [path, hash(readFileSync(path))]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log('PASS evidence revision binding', output);
