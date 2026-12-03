import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { captureAnimationCandidateInputs, verifyAnimationCandidateInputs } from './animation-candidate-inputs.ts';
import { ProjectManager } from '../../project/project-manager.ts';
import { StudioCommandRegistry } from '../studio-command-registry.ts';
import { StudioChangeSetService } from './index.ts';
import { animationPlayerGlb } from '../../../scripts/fixtures/animation-player-glb.ts';

const digest = (value: Uint8Array | string) => createHash('sha256').update(value).digest('hex');
const prefix = '.aigame/local/asset-candidates/';
const sourcePath = `${prefix}selected/source.glb`;
const imagePath = `${prefix}selected/texture.png`;
const failCode = (code: string) => (error: unknown) => (error as { code?: string }).code === code;
function scratch() {
  mkdirSync(resolve('artifacts'), { recursive: true });
  return mkdtempSync(resolve('artifacts/animation-candidate-inputs-'));
}
function put(root: string, path: string, bytes: Uint8Array | string) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), bytes);
}
function operation(source = 'selected model', image = 'selected image') {
  return { command: 'animation.import.create', input: { sourcePath, expectedSourceHash: digest(source),
    imageDependencies: [{ uri: 'texture.png', path: imagePath, expectedHash: digest(image) }] } };
}

await test('only explicitly selected candidate inputs enter disposable preview; unrelated local data remains private', () => {
  const root = scratch(), destination = scratch(), op = operation();
  put(root, sourcePath, 'selected model'); put(root, imagePath, 'selected image');
  put(root, `${prefix}unrelated.glb`, 'not selected'); put(root, '.aigame/local/credentials.json', 'private');
  captureAnimationCandidateInputs(root, destination, [op]);
  assert.equal(readFileSync(join(destination, sourcePath), 'utf8'), 'selected model');
  assert.equal(readFileSync(join(destination, imagePath), 'utf8'), 'selected image');
  assert.equal(existsSync(join(destination, `${prefix}unrelated.glb`)), false);
  assert.equal(existsSync(join(destination, '.aigame/local/credentials.json')), false);
  assert.equal(readFileSync(join(root, sourcePath), 'utf8'), 'selected model');
  verifyAnimationCandidateInputs(root, [op]);
  put(root, imagePath, 'modified image');
  assert.throws(() => verifyAnimationCandidateInputs(root, [op]), failCode('ANIMATION_CANDIDATE_HASH_MISMATCH'));
});

await test('candidate admission rejects conflicting hashes, hidden private paths and unsafe links without broad inventory', () => {
  const root = scratch(), destination = scratch(), op = operation();
  put(root, sourcePath, 'selected model'); put(root, imagePath, 'selected image');
  assert.throws(() => captureAnimationCandidateInputs(root, root, [op]), failCode('CHANGESET_PREVIEW_ROOT_INVALID'));
  assert.throws(() => verifyAnimationCandidateInputs(root, [op, { ...op, input: { ...op.input, expectedSourceHash: '0'.repeat(64) } }]), failCode('ANIMATION_CANDIDATE_HASH_CONFLICT'));
  assert.throws(() => verifyAnimationCandidateInputs(root, [{ command: op.command, input: { sourcePath: '.aigame/local/credentials.json', expectedSourceHash: digest('private') } }]), failCode('ANIMATION_CANDIDATE_PATH_INVALID'));
  assert.throws(() => verifyAnimationCandidateInputs(root, [{ command: op.command, input: { sourcePath: `${prefix}../escape.glb`, expectedSourceHash: digest('private') } }]), failCode('MODEL_TRANSACTION_PATH_UNSAFE'));
  symlinkSync(join(root, `${prefix}selected`), join(root, `${prefix}link`), 'junction');
  assert.throws(() => verifyAnimationCandidateInputs(root, [{ command: op.command, input: { sourcePath: `${prefix}link/source.glb`, expectedSourceHash: digest('selected model') } }]), failCode('MODEL_TRANSACTION_PATH_UNSAFE'));
  captureAnimationCandidateInputs(root, destination, [{ command: 'file.write', input: { sourcePath } },
    { command: op.command, input: { sourcePath: 'incoming/model.glb', expectedSourceHash: digest('snapshot handles this') } }]);
  assert.equal(existsSync(join(destination, '.aigame')), false);
});

await test('ordinary animation ChangeSet previews hidden candidate, pins it through apply and rolls back exact project bytes', async () => {
  const directory = scratch();
  const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(directory, 'studio'), engineVersion: '0.4.0-preview.1' });
  const project = manager.createProject({ parentDirectory: directory, name: 'Candidate input transaction', directoryName: 'game', preset: 'empty-3d', initializeGit: false });
  const bytes = animationPlayerGlb();
  put(project.root, sourcePath, bytes);
  put(project.root, '.aigame/local/private.txt', 'not an animation dependency');
  const manifestPath = join(project.root, 'assets/asset-manifest.json'), before = readFileSync(manifestPath);
  const registry = new StudioCommandRegistry({ projectRoot: project.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe') });
  try {
    const changes = new StudioChangeSetService({ projectRoot: project.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
    const proposal = await changes.propose({ summary: 'Import only the selected local candidate', operations: [{ command: 'animation.import.create', input: {
      sourcePath, expectedSourceHash: digest(bytes), importId: 'import:candidate-test', animationId: 'animation:candidate-test',
      modelId: 'model:candidate-test', resourceId: 'mesh:candidate-test', name: 'Candidate transaction', ticksPerSecond: 60,
      missingNormals: 'generate-flat',
    } }] });
    assert.equal(proposal.status, 'awaitingApproval');
    assert(proposal.files.length > 0);
    assert(proposal.files.every(file => !file.path.startsWith('.aigame/')));
    assert.deepEqual(readFileSync(manifestPath), before);
    await changes.approveAsync(proposal.id);
    put(project.root, sourcePath, Buffer.concat([bytes, Buffer.from([0])]));
    assert.throws(() => changes.apply(proposal.id), failCode('ANIMATION_CANDIDATE_HASH_MISMATCH'));
    assert.deepEqual(readFileSync(manifestPath), before);
    put(project.root, sourcePath, bytes);
    assert.equal(changes.apply(proposal.id).status, 'applied');
    assert.notDeepEqual(readFileSync(manifestPath), before);
    assert.equal(changes.rollback(proposal.id).status, 'rolledBack');
    assert.deepEqual(readFileSync(manifestPath), before);
    assert.deepEqual(readFileSync(join(project.root, sourcePath)), bytes);
    assert.equal(readFileSync(join(project.root, '.aigame/local/private.txt'), 'utf8'), 'not an animation dependency');
  } finally { registry.dispose(); }
});
