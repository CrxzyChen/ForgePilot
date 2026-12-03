import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const evidence = mkdtempSync(resolve('artifacts/component-field-diagnostics-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'fields',
  name: 'Component field diagnostics',
  preset: 'empty-3d',
  initializeGit: false,
});
const scenePath = join(project.root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
scene.objects.push({
  id: 'probe:boss',
  name: 'Boss',
  enabled: true,
  parentId: null,
  order: scene.objects.length,
  components: [
    {
      id: 'probe:boss-state',
      type: 'probe:boss',
      enabled: true,
      data: { targetX: 0, hit: false, phase: '' },
    },
  ],
});
writeFileSync(scenePath, JSON.stringify(scene));
const schema = {
  schemaVersion: '2.0.0-alpha.1',
  components: [
    {
      type: 'probe:boss',
      label: 'Boss',
      fields: [
        { name: 'targetX', type: 'number', default: 0 },
        { name: 'targetZ', type: 'number', default: 0 },
        { name: 'hit', type: 'boolean', default: false },
        { name: 'phase', type: 'string', default: '' },
      ],
    },
  ],
};
const schemaPath = join(project.root, 'capabilities/components.json');
writeFileSync(schemaPath, JSON.stringify(schema));
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
try {
  const before = readFileSync(scenePath);
  const reply = registry.execute('project.validate');
  const result = reply.data as {
    ok: boolean;
    diagnostics: Array<{
      code: string;
      severity: string;
      objectId: string;
      componentId: string;
      missingFields: string[];
    }>;
  };
  assert.equal(result.ok, true);
  assert.equal(result.diagnostics.length, 1);
  assert.equal(
    result.diagnostics[0].code,
    'SCENE_COMPONENT_FIELDS_UNINITIALIZED',
  );
  assert.equal(result.diagnostics[0].severity, 'warning');
  assert.equal(result.diagnostics[0].objectId, 'probe:boss');
  assert.equal(result.diagnostics[0].componentId, 'probe:boss-state');
  assert.deepEqual(result.diagnostics[0].missingFields, ['targetZ']);
  assert.deepEqual(
    readFileSync(scenePath),
    before,
    'Validation must never insert defaults',
  );
  scene.objects.at(-1).components[0].data.targetZ = 0;
  writeFileSync(scenePath, JSON.stringify(scene));
  assert.deepEqual(
    (registry.execute('project.validate').data as typeof result).diagnostics,
    [],
  );
  schema.components[0].fields.push({
    name: 'warningTicks',
    type: 'number',
    default: 60,
  });
  writeFileSync(schemaPath, JSON.stringify(schema));
  assert.deepEqual(
    (registry.execute('project.validate').data as typeof result).diagnostics[0]
      .missingFields,
    ['warningTicks'],
    'Schema additions must be read afresh',
  );
  scene.objects.push(structuredClone(scene.objects.at(-1)));
  writeFileSync(scenePath, JSON.stringify(scene));
  assert.throws(() => registry.execute('project.validate'), /对象 ID 重复/);
  // Resume the prior, persisted missing-field project after the duplicate-ID check.
  scene.objects.pop();
  writeFileSync(scenePath, JSON.stringify(scene));
  const entry = project.manifest.entry.scene;
  const file = 'capabilities/components.json';
  const packageProject = () => prepareNativePlayerPackage(
    project.root,
    { id:project.manifest.id, name:project.manifest.name, version:'1' },
    entry,
    project.manifest.engine.version,
  );
  assert.throws(packageProject, (error: unknown) => {
    const refusal = error as {code: string; details: {path:string; componentId:string; missingFields:string[]}};
    assert.equal(refusal.code,'SDK_COMPONENT_FIELD_REQUIRED');
    assert.equal(refusal.details.path,entry);
    assert.equal(refusal.details.componentId,'probe:boss-state');
    assert.deepEqual(refusal.details.missingFields,['warningTicks']);
    return true;
  });
  registry.execute('scene.component.update', {scene:entry,objectId:'probe:boss',componentId:'probe:boss-state',data:{warningTicks:71}});
  const savedScene = registry.readText(entry);
  const savedRegistry = registry.readText(file);
  const field = {name:'mode',type:'string',default:'active'};
  schema.components[0]!.fields.push(field);
  const saveRegistry = () => registry.execute('project.file.write',{
    path:file, baseHash:savedRegistry.hash, content:JSON.stringify(schema),
  });
  saveRegistry();
  const upgraded = registry.readText(entry);
  const instance = (source:string) => JSON.parse(source).objects.at(-1).components[0];
  assert.deepEqual(instance(upgraded.source),{
    ...instance(savedScene.source),data:{...instance(savedScene.source).data,mode:'active'},
  });
  assert.deepEqual((registry.execute('project.validate').data as typeof result).diagnostics,[]);
  assert.equal(packageProject().payload.scene.objects.at(-1)?.id,'probe:boss');
  registry.execute('history.undo',{});
  assert.equal(registry.readText(entry).hash,savedScene.hash);
  assert.equal(registry.readText(file).hash,savedRegistry.hash);
  field.type='number';
  assert.throws(saveRegistry,/不符合 number schema/u);
  assert.equal(registry.readText(entry).hash,savedScene.hash);
  assert.equal(registry.readText(file).hash,savedRegistry.hash);
  registry.execute('history.redo',{});
  assert.equal(registry.readText(entry).hash,upgraded.hash);
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        originalWarning: result,
        checks: [
          'stable object/component IDs',
          'zero/false/empty are initialized',
          'no scene mutation',
          'fixed warning disappears',
          'schema additions reread',
          'duplicate IDs still rejected',
          'player packaging rejects old missing fields with source location',
          'explicit instance repair keeps existing values',
          'additive defaults save atomically with instances and survive undo/redo',
          'invalid default is refused before changing any source',
        ],
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ evidence, passed: true }));
} finally {
  registry.dispose();
}
