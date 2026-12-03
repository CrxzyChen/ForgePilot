import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync, openSync, ftruncateSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { selectChangeSetPreviewProfile } from './preview-capacity.ts';
import { startChangeSetPreviewWorker } from './preview-executor.ts';
import { parseChangeSetPreview } from './preview-task.ts';
import { createAdmissionState, submitAdmission } from '../../tasks/admission.ts';
import type { ChangeSetPreviewInput } from './preview-protocol.ts';

const root = mkdtempSync(resolve('artifacts/n14-preview-capacity-'));
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
// Transport selection fixture only. Semantic glTF validity remains an importer check.
const bytes = Buffer.alloc(5 * 1024 * 1024);
bytes.write('glTF'); bytes.writeUInt32LE(2, 4); bytes.writeUInt32LE(bytes.length, 8);
writeFileSync(join(root, 'source.glb'), bytes);
const input: ChangeSetPreviewInput = { kind: 'changeset-preview', requestId: 'capacity', projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  proposal: { summary: 'Selected full-size animation', operations: [{ command: 'animation.import.create',
    input: { sourcePath: 'source.glb', expectedSourceHash: hash(bytes) } }] } };

await test('only selected, hash-pinned bounded GLB acquires cold authoring capacity', async () => {
  assert.equal(await selectChangeSetPreviewProfile(input), 'large-animation-authoring/1');
  assert.equal(await selectChangeSetPreviewProfile({ ...input, proposal: { summary: 'Ordinary edit', operations: [
    { command: 'project.file.write', input: { path: 'x.txt', content: 'x', processProfile: 'large-animation-authoring/1' } }] } }), 'ordinary/1');
  assert.throws(() => parseChangeSetPreview({ ...input, processProfile: 'large-animation-authoring/1' }, resolve('target/debug/game-runtime.exe')), { code: 'CHANGESET_PREVIEW_INPUT' });
});
await test('changed source hash, unsafe ownership and oversized source cannot admit a large worker', async () => {
  const bad = (sourcePath: string, expectedSourceHash: string) => ({ ...input, proposal: { ...input.proposal, operations: [
    { command: 'animation.import.create', input: { sourcePath, expectedSourceHash } }] } });
  await assert.rejects(selectChangeSetPreviewProfile(bad('source.glb', '0'.repeat(64))), { code: 'CHANGESET_PREVIEW_SOURCE_CHANGED' });
  await assert.rejects(selectChangeSetPreviewProfile(bad('../source.glb', hash(bytes))), { code: 'MODEL_TRANSACTION_PATH_UNSAFE' });
  await assert.rejects(selectChangeSetPreviewProfile(bad('.aigame/local/private.glb', hash(bytes))), { code: 'CHANGESET_PREVIEW_SOURCE_CHANGED' });
  const fd = openSync(join(root, 'oversized.glb'), 'w'); try { ftruncateSync(fd, 128 * 1024 * 1024 + 1); } finally { closeSync(fd); }
  await assert.rejects(selectChangeSetPreviewProfile(bad('oversized.glb', hash(bytes))), { code: 'CHANGESET_PREVIEW_SOURCE_CHANGED' });
});
await test('approval capacity is tied to the exact awaiting proposal and rechecks current source', async () => {
  mkdirSync(join(root, '.aigame/local/changes'), { recursive: true });
  const id = 'changeset:aaaa-bbbb', proposalHash = hash('proposal');
  writeFileSync(join(root, '.aigame/local/changes/changeset_aaaa-bbbb.json'), JSON.stringify({
    ...input.proposal, id, proposalHash, status: 'awaitingApproval' }));
  const { proposal: _, ...base } = input;
  const approval = { ...base, kind: 'changeset-approval' as const, changeId: id, expectedProposalHash: proposalHash };
  assert.equal(await selectChangeSetPreviewProfile(approval), 'large-animation-authoring/1');
  assert.equal(await selectChangeSetPreviewProfile({ ...approval, expectedProposalHash: hash('other') }), 'ordinary/1');
  writeFileSync(join(root, 'source.glb'), Buffer.alloc(bytes.length));
  try { await assert.rejects(selectChangeSetPreviewProfile(approval), { code: 'CHANGESET_PREVIEW_SOURCE_CHANGED' }); }
  finally { writeFileSync(join(root, 'source.glb'), bytes); }
});
await test('cancellation before admission has no child; oversized ordinary deadlines stay rejected', async () => {
  const task = startChangeSetPreviewWorker(input, { signal: AbortSignal.abort(), taskTimeoutMs: 179999 });
  await assert.rejects(task.result, { code: 'CHANGESET_PREVIEW_CANCELLED' }); await task.closed;
  const ordinary = { ...input, proposal: { summary: 'Ordinary', operations: [{ command: 'project.file.write', input: { path: 'x', content: 'x' } }] } };
  for (const taskTimeoutMs of [30001, 60000, 179999, 180000]) {
    const rejected = startChangeSetPreviewWorker(ordinary, { taskTimeoutMs });
    await assert.rejects(rejected.result, { code: 'CHANGESET_PREVIEW_PROFILE_MISMATCH' }); await rejected.closed;
  }
});
await test('scheduler accepts only bounded remaining changeset time after discovery', () => {
  const request = { ownerId: 'o', projectId: 'p', requestId: 'r', generation: 0, attempt: 1, chain: 'changeset' as const, priority: 'batch' as const, timeoutMs: 179999 };
  assert.doesNotThrow(() => submitAdmission(createAdmissionState('e'), request, 1));
  for (const timeoutMs of [180001, NaN, -1])
    assert.throws(() => submitAdmission(createAdmissionState('e'), { ...request, timeoutMs }, 1), { code: 'TASK_INPUT' });
  for (const chain of ['animation', 'model'] as const)
    assert.throws(() => submitAdmission(createAdmissionState('e'), { ...request, chain }, 1), { code: 'TASK_INPUT' });
});
