import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { ModelImportService } from '../studio/model/model-import-service.ts';
import { startStagedImportInspection } from '../studio/model/model-import-preview-executor.ts';
import { ModelInputStore } from '../studio/model/model-input-store.ts';
import { modelPng } from './fixtures/model-png.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-obj-service-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'game',
  name: 'OBJ settings test',
  preset: 'empty-3d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
const changes = new StudioChangeSetService({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  registry,
});
const service = new ModelImportService(
  project.root,
  resolve('target/debug/ai-game-player.exe'),
);
mkdirSync(join(project.root, 'incoming'));
writeFileSync(
  join(project.root, 'incoming/part.obj'),
  'mtllib part.mtl\nv 0 0 0\nv 100 0 0\nv 0 0 100\nusemtl Paint\nf 1 2 3',
);
writeFileSync(
  join(project.root, 'incoming/part.mtl'),
  'newmtl Paint\nKd .2 .4 .6',
);
const args = {
  importId: 'import:obj-settings',
  modelId: 'model:obj-settings',
  resourceId: 'asset:obj-settings',
  sourcePath: 'incoming/part.obj',
  files: ['incoming/part.obj', 'incoming/part.mtl'],
  license: 'test-generated',
  missingNormals: 'generate-flat',
  objSettings: { metersPerUnit: 0.01, upAxis: 'Z' },
};
const inspected = service.inspect(args);
assert.equal(inspected.status, 'preview');
const create = {
  ...args,
  expectedSnapshotHash: inspected.report.snapshotHash,
  expectedSettingsHash: inspected.report.settingsHash,
};
assert.throws(
  () =>
    service.create({
      ...create,
      objSettings: { metersPerUnit: 1, upAxis: 'Z' },
    }),
  /settings changed/,
);
const descriptorPath = service.create(create).data.descriptorPath;
const proposal = await changes.propose({
  summary: 'Import OBJ with explicit settings',
  operations: [{ command: 'model.import.create', input: create }],
});
assert.equal(existsSync(join(project.root, descriptorPath)), false);
changes.approve(proposal.id);
changes.apply(proposal.id);
const reopened = new ModelImportService(
  project.root,
  resolve('target/debug/ai-game-player.exe'),
).query({ importId: args.importId });
assert.deepEqual(reopened.document, inspected.document);
assert.equal(reopened.report.settingsHash, inspected.report.settingsHash);
const descriptorFile = join(project.root, descriptorPath);
const original = readFileSync(descriptorFile);
const descriptor = JSON.parse(original.toString());
assert.equal(descriptor.importerVersion, 'forgepilot-obj/1');
descriptor.settings.objSettings.metersPerUnit = 1;
writeFileSync(descriptorFile, JSON.stringify(descriptor));
assert.throws(
  () => service.query({ importId: args.importId }),
  /settings integrity/,
);
writeFileSync(descriptorFile, original);
assert.deepEqual(
  service.query({ importId: args.importId }).document,
  reopened.document,
);
const external = join(scratch, 'external');
mkdirSync(join(external, 'materials/textures'), { recursive: true });
writeFileSync(
  join(external, 'textured.obj'),
  'mtllib materials/paint.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nusemtl Paint\nf 1/1 2/2 3/3',
);
writeFileSync(
  join(external, 'materials/paint.mtl'),
  'newmtl Paint\nKd 1 1 1\nmap_Kd textures/paint.png',
);
const png = modelPng(3, 255);
writeFileSync(join(external, 'materials/textures/paint.png'), png);
const selection = await startStagedImportInspection({
  kind: 'staged-inspect',
  projectRoot: project.root,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  selectedFile: join(external, 'textured.obj'),
  requestId: 'obj-textured-selection',
  importId: 'import:textured',
  modelId: 'model:textured',
  resourceId: 'asset:textured',
  missingNormals: 'generate-flat',
  objSettings: { metersPerUnit: 1, upAxis: 'Y' },
}).result;
assert.equal(selection.status, 'preview');
assert.ok(selection.sourceRef);
assert.equal(selection.report.dependencies.length, 3);
assert.equal(selection.preview?.images.length, 1);
assert.deepEqual(Buffer.from(selection.preview!.images[0].bytes), png);
assert.equal(selection.report.settings.objSettings?.metersPerUnit, 1);
const cached = new ModelInputStore(project.root).get(selection.sourceRef!);
assert.equal(cached.files.size, 3);
const stagedArgs = {
  importId: 'import:textured',
  modelId: 'model:textured',
  resourceId: 'asset:textured',
  sourceRef: selection.sourceRef!,
  ...selection.report.settings,
  expectedSettingsHash: selection.report.settingsHash,
  expectedSnapshotHash: selection.report.snapshotHash,
  license: 'test-generated',
};
const stagedProposal = await changes.propose({
  summary: 'Import selected textured OBJ',
  operations: [{ command: 'model.import.create', input: stagedArgs }],
});
changes.approve(stagedProposal.id);
changes.apply(stagedProposal.id);
assert.deepEqual(
  service.query({ importId: 'import:textured' }).report,
  service.inspect(stagedArgs).report,
);
console.log(
  JSON.stringify({
    gate: 'OBJ shared ChangeSet import and settings persistence',
    projectRoot: project.root,
    sourceSettingsSaved: true,
    reopenParity: true,
    staleSettingsRejected: true,
    settingsTamperRejected: true,
    isolatedObjSelectionAndTextureDecode: true,
    immutableObjSourceRefImport: true,
    result: 'passed',
  }),
);
