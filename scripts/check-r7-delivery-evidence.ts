import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readPackageVerification } from '../studio/workspace/game-package-verification.ts';

// Reconcile retained real-Copilot evidence; no regeneration, build or Player launch.
const root = resolve('work/r7-toolchain/signal-lantern');
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const sha = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const source = json(
  join(root, 'assets/provenance/signal-lantern-delivery-source.json'),
);
for (const entry of [
  source.source,
  source.resource,
  ...source.source.materialDependencies,
  ...source.source.textureDependencies,
])
  assert.equal(sha(join(root, entry.path)), entry.sha256, entry.path);
const reportPath = join(root, '.aigame/local/builds/release.json');
const report = json(reportPath);
assert.equal(report.ok, true);
assert.equal(sha(report.zipPath), report.zipSha256);
for (const [path, hash] of Object.entries(report.files))
  assert.equal(sha(join(report.outputDirectory, path)), hash, path);
const compatibility = json(
  join(report.outputDirectory, 'MODEL-EXPORT-COMPATIBILITY.json'),
);
assert.equal(compatibility.models.length, 1);
assert.deepEqual(compatibility.models[0], {
  resourceId: source.resource.id,
  sourceHash: source.source.sha256,
  artifactHash: source.resource.sha256,
  exportCompatibility: source.exportCompatibility,
});
const receipt = readPackageVerification(
  root,
  'package-verification:95a5eaa21c9eb6aeb3fd629b6d6d6f6e9eaabf9fbd891126e0037f2dbba270e5',
);
assert.equal(receipt.reportSha256, sha(reportPath));
assert.equal(receipt.zipSha256, report.zipSha256);
assert.equal(receipt.projectRevision, report.projectRevision);
assert.equal(receipt.verifiedFiles, report.fileCount);
assert.equal(receipt.startup.scriptStatus, 'completed');
assert.equal(receipt.nativeWindow.framesPresented, 5);
const terminal = json(
  join(
    root,
    '.aigame/local/r7-native/delivery-verify-relocated-1-terminal.json',
  ),
);
assert.equal(terminal.threadId, '01a08f0e-6968-7511-b507-6014b6a3e7ac');
assert.equal(terminal.turn.status, 'completed');
assert(terminal.turn.text.includes(receipt.verificationId));
assert(terminal.turn.text.includes(receipt.frame.sha256));
assert(
  terminal.turn.activities.some((row: string) =>
    row.includes('build.verify_package (completed)'),
  ),
);
const evidence = mkdtempSync(resolve('artifacts/r7-delivery-evidence-'));
const result = {
  result: 'passed',
  evidence,
  sourceAndDependencyHashes: 'matched',
  packageCompatibility: 'matched-to-current-source',
  zipSha256: report.zipSha256,
  verificationId: receipt.verificationId,
  frameSha256: receipt.frame.sha256,
  originalThread: terminal.threadId,
  completedTurn: terminal.turn.id,
  freshExecution: false,
  independentEnvironment: false,
  userFinalAcceptance: false,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
