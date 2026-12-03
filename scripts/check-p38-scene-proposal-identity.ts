import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';

const scratch = mkdtempSync(join(tmpdir(), 'p38-scene-identity-'));
mkdirSync(join(scratch, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'identity',
  name: 'Scene identity',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath,
});
try {
  const service = new StudioChangeSetService({
    projectRoot: project.root,
    kernelCliPath,
    registry,
  });
  const operations = [
    {
      command: 'scene.object.create',
      input: {
        scene: 'scenes/main.game.json',
        id: 'identity:object/model',
        name: 'Model',
        parentId: null,
      },
    },
    {
      command: 'scene.component.add',
      input: {
        scene: 'scenes/main.game.json',
        objectId: 'identity:object/model',
        type: 'render:mesh3d',
      },
    },
  ];
  const first = await service.propose({ summary: 'Identity test', operations });
  const second = await service.propose({
    summary: 'Repeat same preview',
    operations,
  });
  assert.deepEqual(
    second.files,
    first.files,
    'Repeated preview must preserve generated component IDs and bytes',
  );
  const approved = service.approve(first.id);
  assert.deepEqual(
    approved.files,
    first.files,
    'Full approval must not regenerate different semantic IDs',
  );
  service.apply(first.id);
  assert.equal(
    readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
    first.files[0].afterText,
  );
  const scene = JSON.parse(first.files[0].afterText!);
  assert.equal(
    new Set(scene.objects[0].components.map((c: { id: string }) => c.id)).size,
    2,
  );
  const duplicate = await service.propose({
    summary: 'Duplicate identity and approval guard',
    operations: [
      {
        command: 'scene.object.duplicate',
        input: {
          scene: 'scenes/main.game.json',
          objectId: 'identity:object/model',
        },
      },
    ],
  });
  const createPreview = registry.createPreviewRegistry.bind(registry);
  registry.createPreviewRegistry = (root) => {
    const preview = createPreview(root);
    const execute = preview.execute.bind(preview);
    preview.execute = (command, input) => {
      const result = execute(command, input);
      appendFileSync(join(root, 'scenes/main.game.json'), '\n');
      return result;
    };
    return preview;
  };
  try {
    assert.throws(() => service.approve(duplicate.id), {
      code: 'CHANGESET_PREVIEW_CHANGED',
    });
    assert.equal(service.read(duplicate.id).status, 'awaitingApproval');
    assert.equal(service.read(duplicate.id).approval, null);
  } finally {
    registry.createPreviewRegistry = createPreview;
  }
  assert.deepEqual(service.approve(duplicate.id).files, duplicate.files);
  service.apply(duplicate.id);
  const duplicatedScene = JSON.parse(
    readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
  );
  assert.equal(duplicatedScene.objects.length, 2);
  const identities = duplicatedScene.objects.flatMap(
    (entry: { id: string; components: Array<{ id: string }> }) => [
      entry.id,
      ...entry.components.map((component) => component.id),
    ],
  );
  assert.equal(new Set(identities).size, identities.length);
  console.log(
    JSON.stringify({
      gate: 'P38 scene preview approval identity',
      repeatedPreview: true,
      exactApprovedBytes: true,
      actualApply: true,
      alteredApprovalRejected: true,
      duplicateIdentitiesUnique: true,
      result: 'passed',
    }),
  );
} finally {
  registry.dispose();
}
