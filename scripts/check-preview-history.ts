import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
const evidence = mkdtempSync(resolve('artifacts/preview-history-'));
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'history',
  name: 'Preview history',
  preset: 'empty-3d',
  initializeGit: false,
});
const options = {
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
};
const owner = new StudioCommandRegistry(options);
const scene = 'scenes/main.game.json';
const original = readFileSync(join(project.root, scene), 'utf8');
const memoryRoot = join(evidence, 'memory'),
  diskRoot = join(evidence, 'disk');
cpSync(project.root, memoryRoot, { recursive: true });
cpSync(project.root, diskRoot, { recursive: true });
const memory = owner.createPreviewRegistry(memoryRoot);
const disk = new StudioCommandRegistry({ ...options, projectRoot: diskRoot });
try {
  assert.throws(() => owner.createPreviewRegistry(project.root), {
    code: 'CHANGESET_PREVIEW_ROOT_INVALID',
  });
  for (let i = 0; i < 6; i++)
    for (const registry of [memory, disk]) {
      registry.execute('scene.object.create', {
        scene,
        id: `probe:object/${i}`,
        name: `Object ${i}`,
      });
      registry.execute('scene.transform.move', {
        scene,
        objectId: `probe:object/${i}`,
        value: { x: i, y: 0, z: i },
      });
    }
  assert.deepEqual(
    JSON.parse(readFileSync(join(memoryRoot, scene), 'utf8')),
    JSON.parse(readFileSync(join(diskRoot, scene), 'utf8')),
  );
  assert.deepEqual(memory.snapshot().history, disk.snapshot().history);
  for (const command of ['history.undo', 'history.undo', 'history.redo']) {
    memory.execute(command);
    disk.execute(command);
    assert.deepEqual(
      JSON.parse(readFileSync(join(memoryRoot, scene), 'utf8')),
      JSON.parse(readFileSync(join(diskRoot, scene), 'utf8')),
    );
    assert.deepEqual(memory.snapshot().history, disk.snapshot().history);
  }
  assert.equal(
    existsSync(join(memoryRoot, '.aigame/local/workspace-history.json')),
    false,
  );
  assert.equal(
    existsSync(join(diskRoot, '.aigame/local/workspace-history.json')),
    true,
  );
  const reopened = new StudioCommandRegistry({
    ...options,
    projectRoot: diskRoot,
  });
  try {
    assert.deepEqual(reopened.snapshot().history, disk.snapshot().history);
  } finally {
    reopened.dispose();
  }
  assert.equal(readFileSync(join(project.root, scene), 'utf8'), original);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        checks: [
          'same-semantic-results',
          'preview-undo-redo-preserved',
          'normal-history-durable',
          'owner-unchanged',
          'same-root-rejected',
        ],
      },
      null,
      2,
    ),
  );
  console.log('PASS isolated preview history:', evidence);
} finally {
  memory.dispose();
  disk.dispose();
  owner.dispose();
}
