import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { ProjectError } from '../studio/contracts/project.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { assertModelTransactionPaths } from '../studio/compiler/resource-path.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p37-recovery-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
mkdirSync(join(scratch, 'projects'));
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'probe',
  name: 'Recovery probe',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const open = () =>
  new StudioCommandRegistry({ projectRoot: project.root, kernelCliPath });
const registry = open();
const path = 'models/probe.model.json';
registry.execute('model.create', {
  path,
  expectedSourceHash: null,
  recipe: {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:probe',
    name: 'Probe',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:plain', name: 'Plain', baseColor: [1, 1, 1, 1] },
    ],
    parts: [
      {
        id: 'part:box',
        name: 'Box',
        parentId: null,
        materialId: 'material:plain',
        geometry: { kind: 'box', size: [1, 1, 1] },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  },
});
registry.dispose();
const service = new ModelResourceService(project.root);
const state = service.query({ path, resourceId: 'asset:probe' });
const plan = service.publish({
  path,
  resourceId: 'asset:probe',
  expectedSourceHash: state.sourceHash,
  expectedManifestHash: state.manifestHash,
  expectedArtifactHash: null,
});
type State = {
  path: string;
  content: string | null;
  encoding?: 'utf8' | 'base64';
};
function write(states: State[]) {
  for (const state of states) {
    const target = join(project.root, state.path);
    if (state.content === null) {
      rmSync(target, { force: true });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, state.content, state.encoding ?? 'utf8');
  }
}
function exact(states: State[]) {
  for (const state of states) {
    const target = join(project.root, state.path);
    if (state.content === null)
      assert.equal(existsSync(target), false, state.path);
    else
      assert.deepEqual(
        readFileSync(target),
        Buffer.from(state.content, state.encoding ?? 'utf8'),
        state.path,
      );
  }
}
const pendingPath = join(
  project.root,
  '.aigame/local/pending-workspace-transaction.json',
);
function journal(phase: string, id: string) {
  writeFileSync(
    pendingPath,
    JSON.stringify({
      schemaVersion: '1.0.0',
      phase,
      entry: {
        id,
        label: 'Interrupted model publication',
        createdAt: new Date().toISOString(),
        before: plan.before,
        after: plan.after,
      },
    }),
  );
}
// Fault injection is confined to this disposable test process; no product hook.
const failing = open();
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath,
  registry: failing,
});
const proposal = await changes.propose({
  summary: 'Publish recovery probe',
  operations: [
    {
      command: 'model.resource.publish',
      input: {
        path,
        resourceId: 'asset:probe',
        expectedSourceHash: state.sourceHash,
        expectedManifestHash: state.manifestHash,
        expectedArtifactHash: null,
      },
    },
  ],
});
changes.approve(proposal.id);
const originalRename = fs.renameSync;
let injected = false;
try {
  fs.renameSync = (from, to) => {
    if (String(to) === join(project.root, plan.data.path)) {
      injected = true;
      throw Object.assign(new Error('Injected model binary rename failure'), {
        code: 'EIO',
      });
    }
    originalRename(from, to);
  };
  syncBuiltinESMExports();
  assert.throws(
    () => changes.apply(proposal.id),
    /Injected model binary rename failure/,
  );
} finally {
  fs.renameSync = originalRename;
  syncBuiltinESMExports();
}
assert(injected);
exact(plan.before);
assert.equal(
  existsSync(pendingPath),
  false,
  'Write failure rolls back immediately',
);
open().dispose();
exact(plan.before);
assert.equal(existsSync(pendingPath), false);
assert.equal(changes.read(proposal.id).status, 'approved');
assert.equal(changes.apply(proposal.id).status, 'applied');
exact(plan.after);
changes.rollback(proposal.id);
exact(plan.before);
failing.dispose();
for (let cut = 0; cut <= plan.after.length; cut++) {
  write(plan.before);
  write(plan.after.slice(0, cut));
  journal('prepared', `prepared-${cut}`);
  open().dispose();
  exact(plan.before);
  assert.equal(existsSync(pendingPath), false);
}
write(plan.after);
journal('applied', 'applied-model-publication');
const recovered = open();
exact(plan.after);
recovered.execute('history.undo');
exact(plan.before);
recovered.execute('history.redo');
exact(plan.after);
recovered.dispose();
write(plan.after);
journal('prepared', 'external-conflict');
const artifact = join(project.root, plan.data.path);
writeFileSync(artifact, Buffer.from('External binary edit'));
assert.throws(open, /WORKSPACE_RECOVERY_CONFLICT|恢复文件已被其他操作修改/);
assert.equal(readFileSync(artifact).toString(), 'External binary edit');
assert(existsSync(pendingPath));
write(plan.after);
open().dispose();
exact(plan.before);
console.log(
  'PASS binary write failure recovery, every prepared cut, applied recovery with exact undo/redo, external binary conflict retention',
);

// A link introduced after planning must not make transaction recovery write outside the project.
const outside = join(scratch, 'outside');
mkdirSync(outside);
const glbState = plan.after.find((s) => s.path === plan.data.path)!;
writeFileSync(
  join(outside, plan.data.path.split('/').at(-1)!),
  Buffer.from(glbState.content!, glbState.encoding),
);
const linkedDirectory = dirname(artifact);
// Only the empty directory created by this isolated fixture is removed, never recursive.
rmdirSync(linkedDirectory);
symlinkSync(outside, linkedDirectory, 'junction');
const sentinel = readFileSync(join(outside, plan.data.path.split('/').at(-1)!));
assert.throws(
  () => service.query({ path, resourceId: 'asset:probe' }),
  /Links are not allowed/,
);
assert.throws(
  () =>
    service.publish({
      path,
      resourceId: 'asset:probe',
      expectedSourceHash: state.sourceHash,
      expectedManifestHash: state.manifestHash,
      expectedArtifactHash: null,
    }),
  /Links are not allowed/,
);
const undo = open();
assert.throws(
  () => undo.execute('history.undo'),
  (error: unknown) =>
    error instanceof ProjectError &&
    error.code === 'MODEL_TRANSACTION_PATH_UNSAFE',
);
undo.dispose();
for (const phase of ['prepared', 'applied']) {
  journal(phase, `linked-artifact-${phase}`);
  assert.throws(
    open,
    (error: unknown) =>
      error instanceof ProjectError &&
      error.code === 'MODEL_TRANSACTION_PATH_UNSAFE',
  );
  assert(existsSync(pendingPath), 'Unsafe recovery retains journal');
}
const untouched =
  existsSync(join(outside, plan.data.path.split('/').at(-1)!)) &&
  createHash('sha256')
    .update(readFileSync(join(outside, plan.data.path.split('/').at(-1)!)))
    .digest('hex') === createHash('sha256').update(sentinel).digest('hex');
console.log(
  JSON.stringify({
    linkedRecoveryRejected: true,
    outsideUnchanged: untouched,
    scratch,
  }),
);
assert(
  untouched,
  'Linked transaction recovery must reject and preserve outside bytes',
);
const dangling = join(project.root, 'assets/dangling-model-dependency');
symlinkSync(join(scratch, 'missing-link-target'), dangling, 'junction');
for (const unsafe of [
  'assets/dangling-model-dependency/mesh.glb',
  '../outside.glb',
  'assets/../outside.glb',
  'assets/name.glb:stream',
  'assets/name.glb.',
  'assets/name.glb ',
  'assets\\name.glb',
  `assets/${String.fromCharCode(0)}.glb`,
]) {
  assert.throws(
    () => assertModelTransactionPaths(project.root, [unsafe]),
    (error: unknown) =>
      error instanceof ProjectError &&
      error.code === 'MODEL_TRANSACTION_PATH_UNSAFE',
  );
}
assertModelTransactionPaths(project.root, ['assets/not-created-yet/mesh.glb']);
console.log(
  'PASS dangling links, traversal, ADS, ambiguous Windows paths and control characters rejected; safe missing output accepted',
);
