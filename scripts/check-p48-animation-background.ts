import { tmpdir } from 'node:os';
import { previewScratchNames } from './r9/scratch-inventory.mjs';
import { startChangeSetPreview } from '../studio/workspace/changesets/preview-task.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { importedPreviewProcessCount } from '../studio/model/model-import-preview-executor.ts';
import { animationPlayerGlb } from './fixtures/animation-player-glb.ts';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
const evidence = mkdtempSync(resolve('artifacts/p48-animation-background-'));
const temporaryRoot = join(evidence, 'temporary');
mkdirSync(temporaryRoot);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporaryRoot;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(
  evidence,
  'compute-service',
);
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'import',
  name: 'Background animation import',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const bytes = animationPlayerGlb();
writeFileSync(join(project.root, 'source.glb'), bytes);
const input = {
  sourcePath: 'source.glb',
  expectedSourceHash: createHash('sha256').update(bytes).digest('hex'),
  importId: 'import:background',
  animationId: 'animation:background',
  modelId: 'model:background',
  resourceId: 'mesh:background',
  name: 'Background test',
  ticksPerSecond: 60,
  missingNormals: 'generate-flat',
};
const manifest = join(project.root, 'assets/asset-manifest.json');
const original = readFileSync(manifest);
const filesBefore = readdirSync(project.root, { recursive: true }).sort(
  (a, b) => String(a).localeCompare(String(b)),
);
const phases: string[] = [];
let pulses = 0;
const timer = setInterval(() => pulses++, 5);
try {
  const result = await registry.executeAsync(
    'animation.import.inspect',
    input,
    {
      onObservationProgress: (message) => phases.push(message),
    },
  );
  assert.equal(result.changed, false);
  const { expectedSourceHash: _hash, ...unbound } = input;
  const resolved = await registry.executeAsync(
    'animation.import.inspect',
    unbound,
  );
  assert.deepEqual(resolved.data, result.data);
  assert.throws(
    () => registry.execute('animation.import.create', unbound),
    /nonempty string/,
  );

  assert.deepEqual(
    result.data,
    registry.execute('animation.import.inspect', input).data,
  );
  assert(phases.length >= 2);
  assert(pulses > 2, 'Background inspection blocked the host event loop');
  assert.equal(importedPreviewProcessCount(), 0);
  const abort = new AbortController();
  await assert.rejects(
    registry.executeAsync('animation.import.inspect', input, {
      signal: abort.signal,
      onObservationProgress: () => abort.abort(),
    }),
    /cancelled/i,
  );
  assert.equal(importedPreviewProcessCount(), 0);
  await assert.rejects(
    registry.executeAsync('animation.import.inspect', {
      ...input,
      expectedSourceHash: '0'.repeat(64),
    }),
    /missing or changed/,
  );
  const preCancelled = AbortSignal.abort();
  await assert.rejects(
    registry.executeAsync('animation.import.inspect', input, {
      signal: preCancelled,
    }),
    /cancelled/i,
  );
  const requests = new ModelImportPreviewRequests();
  const ownedInput = { requestId: 'owned-inspection', source: input };
  const owned = requests.animationInspect(registry, ownedInput, () => true);
  assert.equal(requests.cancel({}, ownedInput.requestId), false);
  await assert.rejects(
    requests.animationInspect(registry, ownedInput, () => true),
    /already active/,
  );
  assert.equal(requests.cancel(registry, ownedInput.requestId), true);
  await assert.rejects(owned, /cancel/i);
  assert.equal(importedPreviewProcessCount(), 0);
  assert.equal(requests.cancel(registry, ownedInput.requestId), false);
  assert.deepEqual(
    (await requests.animationInspect(registry, ownedInput, () => true)).data,
    result.data,
  );
  let current = true;
  const stale = requests.animationInspect(registry, ownedInput, () => current);
  current = false;
  await assert.rejects(stale, /workspace changed/i);
  await assert.rejects(
    requests.animationInspect(
      registry,
      { ...ownedInput, requestId: '../invalid' },
      () => true,
    ),
    /identity/,
  );
  const pending = registry.executeAsync('animation.import.inspect', input);
  registry.dispose();
  await assert.rejects(pending, /cancelled/i);
  assert.equal(importedPreviewProcessCount(), 0);
  assert.deepEqual(readFileSync(manifest), original);
  assert.deepEqual(
    readdirSync(project.root, { recursive: true }).sort((a, b) =>
      String(a).localeCompare(String(b)),
    ),
    filesBefore,
  );
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        pulses,
        phases,
        parity: true,
        cancelled: true,
        disposed: true,
        noProjectWrites: true,
      },
      null,
      2,
    ),
  );
  console.log(
    `PASS animation background inspection, parity, responsiveness, cancellation, disposal and no writes: ${evidence}`,
  );
} finally {
  clearInterval(timer);
  registry.dispose();
}

const proposalRegistry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry: proposalRegistry,
});
const proposalInput = {
  summary: 'Background animation import',
  operations: [{ command: 'animation.import.create', input }],
};
try {
  await assert.rejects(
    changes.propose(proposalInput, { signal: AbortSignal.abort() }),
    /cancelled/i,
  );
  assert.equal(changes.list().length, 0);
  let proposalPulses = 0;
  const pulseTimer = setInterval(() => proposalPulses++, 5);
  let proposed;
  try {
    proposed = await changes.propose(proposalInput);
  } finally {
    clearInterval(pulseTimer);
  }
  assert(proposalPulses > 2);
  assert.equal(proposed.status, 'awaitingApproval');
  assert.deepEqual(readFileSync(manifest), original);
  assert.throws(() => changes.apply(proposed.id));
  const synchronous = changes.prepareProposal(proposalInput);
  assert.equal(proposed.proposalHash, synchronous.proposalHash);
  assert.deepEqual(proposed.files, synchronous.files);
  assert.deepEqual(proposed.operations, synchronous.operations);
  const applied = changes.applyFromCodexToolCall(
    proposed.id,
    proposed.proposalHash,
  );
  assert.equal(applied.status, 'applied');
  changes.rollback(proposed.id);
  assert.deepEqual(readFileSync(manifest), original);
  // Cancellation while work is pending must not persist a partial proposal.
  const count = changes.list().length;
  const pendingProposal = changes.propose(proposalInput);
  proposalRegistry.dispose();
  await assert.rejects(pendingProposal, /cancelled/i);
  assert.equal(changes.list().length, count);
  assert.equal(importedPreviewProcessCount(), 0);
  writeFileSync(
    join(evidence, 'proposal-result.json'),
    JSON.stringify(
      {
        passed: true,
        proposalPulses,
        parity: true,
        approvalRequired: true,
        nativeApplyAndRollback: true,
        disposeWithoutProposal: true,
      },
      null,
      2,
    ),
  );
  console.log(
    `PASS background proposal, synchronous hash parity, native approval, rollback and cancellation: ${evidence}`,
  );
} finally {
  proposalRegistry.dispose();
}

const scratchNames = () => previewScratchNames(tmpdir());
const scratchBefore = scratchNames();
const cancelDuringBuild = new AbortController();
let sawBuild = false;
let sawOwnedScratch = false;
await assert.rejects(
  startChangeSetPreview(
    {
      kind: 'changeset-preview',
      requestId: 'cancel-building',
      projectRoot: project.root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      proposal: proposalInput,
    },
    {
      signal: cancelDuringBuild.signal,
      onProgress: () => {
        sawBuild = true;
        sawOwnedScratch = scratchNames().some(
          (name) => !scratchBefore.includes(name),
        );
        cancelDuringBuild.abort();
      },
    },
  ).result,
  /cancelled/i,
);
assert(sawBuild);
assert(
  sawOwnedScratch,
  'The test must observe the service scratch directory before checking its removal',
);
assert.deepEqual(scratchNames(), scratchBefore);
assert.equal(importedPreviewProcessCount(), 0);
console.log(
  'PASS cancellation during proposal build removes parent-owned scratch directory',
);
