import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  cpSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { previewScratchNames } from './r9/scratch-inventory.mjs';
import { createHash } from 'node:crypto';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
const output = mkdtempSync(resolve('artifacts/p52-animation-approval-'));
const temporaryRoot = join(output, 'temporary');
mkdirSync(temporaryRoot);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporaryRoot;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(output, 'compute-service');
const base = JSON.parse(readFileSync(process.argv[2], 'utf8')).root,
  root = join(output, 'project');
cpSync(base, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((x) => x === '.git' || x === '.aigame'),
});
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const originalScene = registry.readText('scenes/main.game.json').source,
  scene = JSON.parse(originalScene),
  object = scene.objects[0],
  mesh = object.components.find(
    (c: { type: string }) => c.type === 'render:mesh3d',
  );
const source = registry.readText(mesh.data.animation.sourcePath);
const recipe = JSON.parse(
  registry.readText('animations/lod/strip.bone-lod.json').source,
);
const resourcePath = 'animations/lod/worker.bone-lod.json';
const preview = registry.execute('animation.bone_lod.preview', {
  resourcePath,
  expectedResourceHash: null,
  id: 'bone-lod:worker',
  inspection: recipe.inspection,
}).data as {
  content: string;
  operations: { command: string; input: Record<string, unknown> }[];
};
const proposal = {
  summary: 'Background recipe and scene',
  operations: [
    ...preview.operations,
    {
      command: 'scene.mesh.bone_lod',
      input: {
        scene: 'scenes/main.game.json',
        objectId: object.id,
        componentId: mesh.id,
        boneLod: {
          schemaVersion: '1.0.0',
          resourcePath,
          resourceHash: createHash('sha256')
            .update(preview.content)
            .digest('hex'),
          minimumDistance: 10,
        },
      },
    },
  ],
};
const scratches = () => previewScratchNames(tmpdir());
const beforeScratch = scratches();
let heartbeat = 0;
const timer = setInterval(() => heartbeat++, 10);
try {
  const initial = changes.list().length;
  await assert.rejects(
    changes.propose(proposal, { signal: AbortSignal.abort() }),
    /abort|cancel/i,
  );
  const cancellation = new AbortController(),
    pending = changes.propose(proposal, { signal: cancellation.signal });
  const abort = setTimeout(() => cancellation.abort(), 30);
  await assert.rejects(pending, /abort|cancel/i);
  clearTimeout(abort);
  assert.equal(changes.list().length, initial);
  assert.equal(
    registry.readText('scenes/main.game.json').source,
    originalScene,
  );
  let proposed = await changes.propose(proposal);
  assert.equal(proposed.status, 'awaitingApproval');
  assert.equal(
    registry.readText('scenes/main.game.json').source,
    originalScene,
  );
  const controller = new AbortController(),
    cancelApprove = changes.approveAsync(proposed.id, undefined, {
      signal: controller.signal,
    });
  assert.equal(changes.read(proposed.id).status, 'awaitingApproval');
  const stop = setTimeout(() => controller.abort(), 30);
  await assert.rejects(cancelApprove, /abort|cancel/i);
  clearTimeout(stop);
  assert.equal(changes.read(proposed.id).status, 'awaitingApproval');
  const rejectedWhileComputing = changes.approveAsync(proposed.id);
  changes.reject(proposed.id);
  await assert.rejects(rejectedWhileComputing, /变化|状态|审批/);
  assert.equal(changes.read(proposed.id).status, 'rejected');
  proposed = await changes.propose(proposal);
  const stale = changes.approveAsync(proposed.id);
  writeFileSync(join(root, source.path), source.source + '\n');
  try {
    await assert.rejects(stale, /变化|changed|STALE/i);
  } finally {
    writeFileSync(join(root, source.path), source.source);
  }
  assert.equal(changes.read(proposed.id).status, 'awaitingApproval');
  await assert.rejects(
    changes.approveAsync(proposed.id, ['operation:1', 'operation:1']),
    /无效|列表/,
  );
  const approved = await changes.approveAsync(proposed.id);
  assert.equal(approved.status, 'approved');
  assert.equal(
    registry.readText('scenes/main.game.json').source,
    originalScene,
  );
  assert.equal(changes.apply(proposed.id).status, 'applied');
  assert.equal(registry.readText(resourcePath).source, preview.content);
  changes.rollback(proposed.id);
  assert.equal(
    registry.readText('scenes/main.game.json').source,
    originalScene,
  );
  assert.throws(() => registry.readText(resourcePath));
  const codex = await changes.propose(proposal);
  const applied = changes.applyFromCodexToolCall(codex.id, codex.proposalHash);
  assert.equal(applied.approval?.authority?.kind, 'codex');
  assert.equal(applied.status, 'applied');
  changes.rollback(codex.id);
  assert(heartbeat > 10);
  assert.deepEqual(scratches(), beforeScratch);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        heartbeat,
        proposalCancelNoPersistence: true,
        approvalCancelNoGrant: true,
        rejectionRacePreserved: true,
        staleRejected: true,
        invalidSelectionRejected: true,
        atomicFiles: true,
        exactInverse: true,
        nativeApprovalPreserved: true,
        scratchReleased: true,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS background animation proposal/approval, cancellation, rejection race, stale checks, inverse and native authority: ' +
      output,
  );
} finally {
  clearInterval(timer);
  registry.dispose();
}
