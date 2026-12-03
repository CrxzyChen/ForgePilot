import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';

const evidence = resolve('artifacts/r10-native-prefab-hierarchy-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Prefab Hierarchy',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const binary = resolve('target/debug/game-runtime.exe');
const put = (path: string, value: unknown) =>
  writeFileSync(join(project.root, path), JSON.stringify(value));
const prefab = {
  schemaVersion: '2.0.0-alpha.1',
  id: 'source:prefab/tree',
  name: 'Tree',
  rootObjectIds: ['source:root'],
  objects: [
    {
      id: 'source:child',
      name: 'Child',
      parentId: 'source:root',
      enabled: true,
      visible: false,
      locked: false,
      order: 2,
      components: [],
    },
    {
      id: 'source:root',
      name: 'Root',
      parentId: null,
      enabled: false,
      visible: true,
      locked: false,
      order: 1,
      components: [],
    },
  ],
};
mkdirSync(join(project.root, 'prefabs'), { recursive: true });
put('prefabs/tree.prefab.json', prefab);
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: ['prefabs/tree.prefab.json'],
  modules: [{ id: 'fixture:module', source: 'scripts/gameplay.ts' }],
  systems: ['create', 'inspect'].map((name) => ({
    id: `fixture:${name}`,
    module: 'fixture:module',
    export: name,
    writable: [],
    object_namespace: 'spawn',
  })),
});
put('scripts/runtime.json', manifest);
writeFileSync(
  join(project.root, 'scripts/gameplay.ts'),
  `
import {defineSystem} from '@aigame/sdk';
export const create=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0){
  ctx.instantiatePrefab('source:prefab/tree','spawn:a');
  ctx.instantiatePrefab('source:prefab/tree','spawn:b');
  if(ctx.queryObjects().length!==0)throw Error('early membership');
 } else if(ctx.tick===1){
  ctx.writeObjectState!('spawn:a',{...ctx.readObject!('spawn:a').local,enabled:true});
 } else if(ctx.tick===2){ctx.destroy('spawn:a');}
}});
export const inspect=defineSystem({onFixedUpdate(ctx){
 if(ctx.queryObjects().length!==(ctx.tick<2?4:2))throw Error('membership');
 for(const id of ctx.queryObjects()){
  const r=ctx.readObject!(id);
  const child=id.includes('/'); const instance=id.split('/')[0];
  if(r.local.parent!==(child?instance:null))throw Error('parent mapping');
  if(r.local.name!==(child?'Child':'Root'))throw Error('name');
  if(r.local.order!==(child?2:1))throw Error('order');
  if(r.effective.enabled!==(instance==='spawn:a'&&ctx.tick===1))throw Error('instance isolation');
  if(child&&r.effective.visible)throw Error('hidden child');
 }
}});`,
);
const prepared = prepareNativeProjectDefinition(project.root);
assert.equal(
  (prepared.command.registry as { schemaVersion: string }).schemaVersion,
  'native-registry/2',
);
const session = await NativeProjectSession.open(project.root, binary);
let restored: NativeProjectSession | undefined;
try {
  const first = await session.advance([[]]);
  assert.equal(first.failure, null);
  const checkpoint = await session.checkpoint();
  restored = await NativeProjectSession.open(project.root, binary);
  assert.notEqual(restored.pid, session.pid);
  await restored.restore(checkpoint);
  const continued = await session.advance([[], []]);
  const replayed = await restored.advance([[], []]);
  assert.equal(continued.failure, null);
  assert.equal(replayed.failure, null);
  assert.deepEqual(continued.ticks, replayed.ticks);
  assert.deepEqual(await session.checkpoint(), await restored.checkpoint());
  assert.deepEqual(
    JSON.parse(
      readFileSync(join(project.root, 'prefabs/tree.prefab.json'), 'utf8'),
    ),
    prefab,
  );
  manifest.version = 'game-project/4';
  put('scripts/runtime.json', manifest);
  assert.throws(
    () => prepareNativeProjectDefinition(project.root),
    (e: unknown) =>
      e !== null &&
      typeof e === 'object' &&
      'code' in e &&
      e.code === 'NATIVE_PREFAB_SEMANTICS_UNSUPPORTED',
  );
  manifest.version = 'game-project/5';
  put('scripts/runtime.json', manifest);
  const sourcePaths = [
    'scripts/check-r10-native-prefab-hierarchy.ts',
    'studio/compiler/native-prefab-loader.ts',
    'studio/compiler/native-project-loader.ts',
    'crates/engine-world/src/native_components/prefab.rs',
    'crates/engine-world/src/native_components/structure.rs',
    'crates/engine-world/src/native_schema/prefabs.rs',
    'crates/engine-world/src/native_object_graph.rs',
  ];
  const result = {
    fixtureRevision: 'native-prefab-hierarchy/1',
    result: 'passed',
    checks: [
      'unsorted source hierarchy',
      'names and order preserved',
      'hidden/disabled inheritance',
      'parent remapping',
      'callback visibility',
      'independent instances',
      'exact process restore',
      'subtree deletion',
      'source unchanged',
      'old manifest rejects unsupported semantics',
    ],
    first,
    checkpoint,
    continued,
    qualification: 'NOT_RUN',
    output,
    sourceHashes: Object.fromEntries(
      sourcePaths.map((path) => [
        path,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ]),
    ),
    binaryHash: createHash('sha256').update(readFileSync(binary)).digest('hex'),
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({ result: result.result, checks: result.checks, output }),
  );
} finally {
  await restored?.close();
  await session.close();
}
