import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { type NativeAdvance } from '../studio/contracts/session-data.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const evidence = resolve('artifacts/r10-native-typed-query-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Typed Query',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const read = (p: string) =>
  JSON.parse(readFileSync(join(project.root, p), 'utf8'));
const put = (p: string, value: unknown) =>
  writeFileSync(join(project.root, p), JSON.stringify(value));
put('capabilities/components.json', {
  schemaVersion: '2.0.0-alpha.1',
  components: ['rare', 'common'].map((name) => ({
    type: `query:${name}`,
    label: name,
    fields: [{ name: 'n', type: 'number', default: 0 }],
  })),
});
const scene = read('scenes/main.game.json');
scene.objects = Array.from({ length: 2048 }, (_, i) => ({
  id: `obj:o${String(i).padStart(4, '0')}`,
  name: `Object ${i}`,
  parentId: null,
  enabled: true,
  visible: true,
  order: i,
  components: [
    {
      id: 'instance:n',
      type: i % 400 === 0 && i < 2000 ? 'query:rare' : 'query:common',
      enabled: true,
      data: { n: 0 },
    },
  ],
}));
put('scenes/main.game.json', scene);
const manifest = read('scripts/runtime.json');
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: [],
  modules: [{ id: 'sys:module', source: 'scripts/gameplay.ts' }],
  systems: ['mutate', 'inspect'].map((name) => ({
    id: `sys:${name}`,
    module: 'sys:module',
    export: name,
    writable: [],
    object_namespace: 'obj',
  })),
});
put('scripts/runtime.json', manifest);
writeFileSync(
  join(project.root, 'scripts/gameplay.ts'),
  `import {defineSystem} from '@aigame/sdk';
function keys(c){let after=null,result=[];do{const p=c.queryComponents('query:rare',after,2);result.push(...p.keys);after=p.next;}while(after);return result;}
export const mutate=defineSystem({onFixedUpdate(c){
 const old=keys(c).map(k=>k.object+'/'+k.component).join('|');
 if(c.tick===0){c.removeComponent('obj:o0000','instance:n');c.addTypedComponent('obj:o0001','instance:extra','query:rare',{n:4});c.setComponentEnabled('obj:o0400','instance:n',false);}
 if(c.tick===1){c.destroy('obj:o0400');c.spawnTyped('obj:new',{'instance:n':{component_type:'query:rare',value:{n:7}}});}
 if(c.tick===2)for(const k of keys(c))c.removeComponent(k.object,k.component);
 if(c.tick===3)c.spawnTyped('obj:new2',{'instance:b':{component_type:'query:rare',value:{n:2}},'instance:a':{component_type:'query:rare',value:{n:1}}});
 if(c.tick===4){c.writeField('obj:new2','instance:a','/n',9);c.setComponentEnabled('obj:new2','instance:b',false);}
 if(keys(c).map(k=>k.object+'/'+k.component).join('|')!==old)throw Error('early structural visibility');
}});
export const inspect=defineSystem({onFixedUpdate(c){
 const found=keys(c), names=found.map(k=>k.object+'/'+k.component);
 const expected=c.tick===0?['obj:o0001/instance:extra','obj:o0400/instance:n','obj:o0800/instance:n','obj:o1200/instance:n','obj:o1600/instance:n']:c.tick===1?['obj:new/instance:n','obj:o0001/instance:extra','obj:o0800/instance:n','obj:o1200/instance:n','obj:o1600/instance:n']:c.tick===2?[]:['obj:new2/instance:a','obj:new2/instance:b'];
 if(names.join('|')!==expected.join('|'))throw Error('index membership/order');
 if(c.queryComponents('query:unknown').keys.length)throw Error('unknown type');
 if(c.tick===0&&c.readComponentEnabled('obj:o0400','instance:n'))throw Error('disabled member lost');
 const values=c.readBatch(found.map(k=>({...k,pointer:'/n'})));
 if(c.tick===4&&(values[0]!==9||c.readComponentEnabled('obj:new2','instance:b')))throw Error('field/flag lost');
 c.setState([...(c.getState()||[]),{tick:c.tick,keys:found,values}]);
}});`,
);
const binary = resolve('target/debug/game-runtime.exe'),
  playerBinary = resolve('target/debug/ai-game-player.exe');
const session = await NativeProjectSession.open(project.root, binary, {
  observe: true,
});
let replay: NativeProjectSession | undefined;
try {
  assert.equal((await session.advance([[]])).failure, null);
  const saved = await session.checkpoint();
  replay = await NativeProjectSession.open(project.root, binary, {
    observe: true,
  });
  await replay.restore(saved);
  const continuous = await session.advance([[], [], [], []]);
  assert.equal(continuous.failure, null);
  const receipts: unknown[] = [];
  for (let i = 0; i < 4; i++) {
    const step: NativeAdvance = await replay.advance([[]]);
    assert.equal(step.failure, null);
    receipts.push(...step.ticks);
  }
  assert.deepEqual(receipts, continuous.ticks);
  const final = await session.checkpoint();
  assert.deepEqual(await replay.checkpoint(), final);
  const service = new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: playerBinary,
    engineVersion: 'test',
  });
  const built = await service.build('development');
  const request = join(output, 'request.json');
  writeFileSync(request, JSON.stringify({ ticks: 5 }));
  for (let run = 0; run < 3; run++) {
    const observed = join(output, `player-${run}.json`);
    const child = spawnSync(
      playerBinary,
      [
        '--package',
        join(built.outputDirectory, 'game/player-package.json'),
        '--observe-runtime',
        observed,
        '--request',
        request,
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 45000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.deepEqual(
      JSON.parse(readFileSync(observed, 'utf8')).checkpoint,
      final,
    );
  }
  const paths = [
    'crates/engine-world/src/native_components.rs',
    'crates/engine-world/src/native_components/query.rs',
    'crates/engine-world/src/native_components/query/tests.rs',
    'crates/engine-world/src/native_components/structure.rs',
    'crates/engine-script-quickjs/src/world_bindings/binding.rs',
    'crates/engine-runtime/src/native_execution/checkpoint.rs',
    'sdk/game-sdk/game-sdk.d.ts',
    'docs/testing/R10-NATIVE-TYPED-QUERY-v1.json',
    'scripts/check-r10-native-typed-query.ts',
  ];
  const hash = (p: string) =>
    createHash('sha256').update(readFileSync(p)).digest('hex');
  const result = {
    fixtureRevision: 'native-typed-query/1',
    result: 'passed',
    objects: 2048,
    matchedInitially: 5,
    output,
    checks: [
      'SDK indexed paging',
      'same callback structure invisibility',
      'subsequent system visibility',
      'disabled members',
      'remove/add/destroy/spawn',
      'multiple same-type instances on one object',
      'field/flag writes',
      'fresh process restore',
      'one/four tick batch equality',
      'three independent Player processes',
    ],
    sourceHashes: Object.fromEntries(paths.map((p) => [p, hash(p)])),
    nativeBinaryHash: hash(binary),
    playerBinaryHash: hash(playerBinary),
    qualification: 'NOT_RUN',
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ result: 'passed', output }));
} finally {
  await replay?.close();
  await session.close();
}
