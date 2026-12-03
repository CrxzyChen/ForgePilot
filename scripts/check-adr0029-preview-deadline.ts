import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { digest } from './r10/architecture-inventory.ts';
import { runAsyncArchitectureGate } from './r10/evidence.ts';
import { parseChangeSetPreview } from '../studio/workspace/changesets/preview-task.ts';
import { startChangeSetPreviewWorker } from '../studio/workspace/changesets/preview-executor.ts';

const actualPath = 'artifacts/engine-functional/R17/P88-01-authoring-working-cancel/run-vCuJyH/result.json';
const actual = JSON.parse(readFileSync(actualPath, 'utf8'));
const input = { kind: 'changeset-preview' as const, requestId: 'deadline-rejection',
  projectRoot: resolve('artifacts/engine-product/ADR0029'),
  kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  proposal: { summary: 'Deadline rejection before worker startup', operations: [{ command: 'project.file.write', input: { path: 'review.txt', content: 'candidate' } }] } };

await runAsyncArchitectureGate('ADR0029-PREVIEW', [
  { id: 'ADR0029-PREVIEW-ACTUAL', run() {
    assert.equal(actual.status, 'PASS'); assert.equal(actual.cases.length, 2);
    assert(actual.cases.every((c: { status: string }) => c.status === 'PASS'));
    assert.deepEqual(actual.changedInputs, []);
    for (const [path, hash] of Object.entries(actual.hashes)) assert.equal(digest(readFileSync(path)), hash, path);
    for (const [path, hash] of Object.entries(actual.artifactHashes)) assert.equal(digest(readFileSync(path)), hash, path);
    return { actualPath, originalCasesUnchanged: true, realBuildingCancellationAndFreshPreview: true, qualification: 'NOT_RUN' };
  } },
  { id: 'ADR0029-PREVIEW-NEGATIVES', async run() {
    for (const taskTimeoutMs of [0, -1, 1.5, NaN, Infinity, 30001, 60000, 180000]) {
      const task = startChangeSetPreviewWorker(input, { taskTimeoutMs });
      await assert.rejects(task.result, { code: 'CHANGESET_PREVIEW_PROFILE_MISMATCH' });
      await task.closed;
    }
    assert.throws(() => parseChangeSetPreview({ ...input, processProfile: 'large-animation-authoring/1' }, resolve('target/debug/game-runtime.exe')), { code: 'CHANGESET_PREVIEW_INPUT' });
    const signal = new AbortController(); signal.abort();
    const task = startChangeSetPreviewWorker(input, { signal: signal.signal, taskTimeoutMs: 29999 });
    await assert.rejects(task.result, { code: 'CHANGESET_PREVIEW_CANCELLED' }); await task.closed;
    return { invalidDeadlinesRejected: 8, projectProfileRejected: true, preStartCancellationPreserved: true };
  } },
], [process.argv[1]!, actualPath, ...Object.keys(actual.hashes), ...Object.keys(actual.artifactHashes)],
{ scope: 'Actual existing preview/cancellation assertions and bounded remaining deadline; no R17 plan resumption or capacity qualification' });
