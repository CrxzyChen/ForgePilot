import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { checkPhysicsPrefabHostSave } from './r10/physics-prefab-host-save.ts';
const base = resolve('artifacts/r10-physics-studio-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const files = [
  ...nativeRuntimeEvidenceSources(),
  binary,
  'scripts/check-r10-physics-studio-save.ts',
  'docs/testing/R10-PHYSICS-STUDIO-SAVE-v1.json',
  'docs/testing/R10-PHYSICS-PREFAB-HOST-SAVE-v1.json',
  'scripts/r10/physics-prefab-host-save.ts',
];
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const fingerprint = () =>
  Object.fromEntries(files.map((path) => [path, hash(path)]));
const hashes = fingerprint();
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const sessions: NativeProjectSession[] = [];
const hosts: NativeSessionHost[] = [];
const frames = (count: number) => Array.from({ length: count }, () => []);
const results: unknown[] = [];
let failure: string | null = null;
try {
  for (const dim of ['2d', '3d'] as const) {
    const project = manager.createProject({
      parentDirectory: output,
      directoryName: dim,
      name: `Physical save ${dim}`,
      preset: 'empty-2d',
      initializeGit: false,
    });
    const put = (path: string, value: unknown) =>
      writeFileSync(join(project.root, path), JSON.stringify(value));
    const manifest = JSON.parse(
      readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
    );
    const axes = dim === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
    const vector = (x: number, other = x) =>
      Object.fromEntries(axes.map((a) => [a, a === 'x' ? x : other]));
    Object.assign(manifest, {
      version: dim === '2d' ? 'game-project/6' : 'game-project/7',
      persistence: 'native-persistence-mailbox/2',
      prefabs: [],
      builtin_components: [
        `core:transform${dim}`,
        `physics:collider${dim}`,
        `physics:rigidbody${dim}`,
      ],
      modules: [{ id: 'fixture:module', source: 'scripts/physical.ts' }],
      systems: [
        {
          id: 'fixture:run',
          module: 'fixture:module',
          export: 'run',
          writable: [{ object: 'fixture:body', component: 'instance:t' }],
          object_namespace: 'fixture',
        },
      ],
      physics: {
        version: 'native-scene-physics/1',
        dimension: dim,
        gravity: axes.map(() => 0),
        capacity: 8,
        layers: [{ name: 'solid', collidesWith: ['solid'] }],
      },
    });
    put('scripts/runtime.json', manifest);
    put('scenes/main.game.json', {
      schemaVersion: '2.0.0-alpha.1',
      id: 'fixture:scene',
      name: 'Physical save',
      space: dim,
      objects: [
        {
          id: 'fixture:body',
          name: 'Body',
          enabled: true,
          parentId: null,
          order: 0,
          components: [
            {
              id: 'instance:t',
              type: `core:transform${dim}`,
              enabled: true,
              data: {
                position: vector(0.1, 0),
                rotation: dim === '2d' ? 0 : vector(0),
                scale: vector(1),
              },
            },
            {
              id: 'instance:c',
              type: `physics:collider${dim}`,
              enabled: true,
              data: {
                shape: 'box',
                size: vector(1),
                offset: vector(0),
                isTrigger: false,
                layer: 'solid',
              },
            },
            {
              id: 'instance:r',
              type: `physics:rigidbody${dim}`,
              enabled: true,
              data: {
                bodyType: 'dynamic',
                velocity: vector(1, 0),
                gravityScale: 1,
                mass: 1,
                linearDamping: 0,
              },
            },
          ],
        },
      ],
    });
    const code = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0)ctx.setState({request:ctx.requestLoad('campaign')});
 else if(ctx.tick===1){
   if(ctx.takePersistenceResult(ctx.getState().request)?.outcome.status!=='missing')throw Error('missing result');
   ctx.setState({request:ctx.requestSave('campaign')});
 }else if(ctx.tick===2){
   if(ctx.takePersistenceResult(ctx.getState().request)?.outcome.status!=='saved')throw Error('saved result');
   ctx.setState({complete:true});
 }else if(ctx.takePersistenceResult('save:1')!==null)throw Error('duplicate completion');
}});`;
    const scriptPath = join(project.root, 'scripts/physical.ts');
    writeFileSync(scriptPath, code);
    const storeRoot = join(output, `${dim}-saves`),
      store = new PlayerSaveStore(storeRoot, 'fixture:physical-studio');
    const open = async () => {
      const session = await NativeProjectSession.open(project.root, binary, {
        observe: true,
      });
      sessions.push(session);
      return session;
    };
    const writer = await open();
    const first = await writer.advancePersistent(frames(6), store);
    assert.equal(first.status, 'advanced');
    assert.equal(first.final.tick, 6);
    assert.deepEqual(
      first.persistence.map((r) => r.status),
      ['missing', 'saved'],
    );
    const keys = [{ object: 'fixture:body', component: 'instance:t' }];
    const expected = writer.observe(keys).components;
    await writer.savePersistent(store, 'manual');
    const saved = store.read('manual');
    assert.equal(saved.status, 'loaded');
    const reader = await open();
    assert.notEqual(reader.pid, writer.pid);
    const loaded = await reader.advancePersistent(frames(6), store);
    assert.equal(loaded.status, 'replaced');
    assert.equal(loaded.final.tick, 2);
    assert.deepEqual(
      loaded.persistence.map((r) => r.status),
      ['loaded'],
    );
    const continued = await reader.advancePersistent(frames(4), store);
    assert.equal(continued.status, 'advanced');
    assert.equal(continued.persistence.length, 0);
    assert.deepEqual(reader.observe(keys).components, expected);
    await reader.savePersistent(store, 'compare');
    assert.deepEqual(store.read('compare'), saved);
    const a = await writer.advance(frames(8)),
      b = await reader.advance(frames(8));
    assert.equal(a.failure, null);
    assert.deepEqual(a.ticks, b.ticks);
    await writer.savePersistent(store, 'final-a');
    await reader.savePersistent(store, 'final-b');
    assert.deepEqual(store.read('final-a'), store.read('final-b'));
    await reader.loadPersistent(store, 'manual');
    assert.equal(reader.tick, 6);
    assert.deepEqual(reader.observe(keys).components, expected);
    const before = reader.observe(keys),
      path = join(storeRoot, 'manual.json'),
      originalFile = readFileSync(path);
    writeFileSync(path, originalFile.subarray(0, 30));
    await assert.rejects(reader.loadPersistent(store, 'manual'), {
      code: 'SAVE_CORRUPT',
    });
    assert.deepEqual(reader.observe(keys), before);
    writeFileSync(path, originalFile);
    assert.equal(saved.status, 'loaded');
    if (saved.status !== 'loaded') throw Error('missing');
    const envelope = saved.data as {
      checkpoint: { base64: string };
      scene: string;
    };
    store.write('wrong-scene', 3, {
      ...envelope,
      scene: 'scenes/other.game.json',
    });
    await assert.rejects(reader.loadPersistent(store, 'wrong-scene'), {
      code: 'NATIVE_SAVE_REVISION_CONFLICT',
    });
    store.write('bad-solver', 3, {
      ...envelope,
      checkpoint: { ...envelope.checkpoint, base64: 'AAAA' },
    });
    await assert.rejects(reader.loadPersistent(store, 'bad-solver'), {
      code: 'SDK_PHYSICS_SAVE_INVALID',
    });
    assert.deepEqual(reader.observe(keys), before);
    writeFileSync(scriptPath, code + '\n// changed source');
    await assert.rejects(reader.loadPersistent(store, 'manual'), {
      code: 'NATIVE_SAVE_REVISION_CONFLICT',
    });
    assert.deepEqual(reader.observe(keys), before);
    writeFileSync(scriptPath, code);
    const oldPid = writer.pid;
    await writer.close();
    const fresh = await open();
    assert.notEqual(fresh.pid, oldPid);
    await fresh.loadPersistent(store, 'manual');
    assert.deepEqual(fresh.observe(keys).components, expected);
    const x = await fresh.advance(frames(8)),
      y = await reader.advance(frames(8));
    assert.deepEqual(x.ticks, y.ticks);
    await fresh.savePersistent(store, 'fresh-final');
    assert.deepEqual(store.read('fresh-final'), store.read('final-a'));
    const host = await NativeSessionHost.open(project.root, binary, {
      observe: true,
      persistence: { root: storeRoot, gameId: 'fixture:physical-studio' },
    });
    hosts.push(host);
    const hostLoaded = await host.advancePersistent(frames(6));
    assert.equal(hostLoaded.status, 'replaced');
    assert.equal(hostLoaded.final.tick, 2);
    const hostContinued = await host.advancePersistent(frames(4));
    assert.equal(hostContinued.status, 'advanced');
    assert.equal(hostContinued.persistence.length, 0);
    assert.deepEqual((await host.observe(keys)).components, expected);
    await host.savePersistent('worker');
    assert.deepEqual(store.read('worker'), saved);
    await host.advance(frames(8));
    await host.loadPersistent('manual');
    assert.deepEqual((await host.observe(keys)).components, expected);
    await host.close();
    results.push({
      dimension: dim,
      writerPid: oldPid,
      readerPid: reader.pid,
      freshPid: fresh.pid,
      sdkSavedTick: 2,
      manualTick: 6,
      finalTick: 14,
      manualHash: hash(path),
    });
    await reader.close();
    await fresh.close();
    results.push({
      prefabSaves: await checkPhysicsPrefabHostSave(
        project.root,
        binary,
        output,
        dim,
      ),
    });
    manager.closeProject();
  }
  assert.deepEqual(
    fingerprint(),
    hashes,
    'sources changed during evidence run',
  );
} catch (e) {
  failure = e instanceof Error ? `${e.stack}` : String(e);
} finally {
  await Promise.allSettled(sessions.map((s) => s.close()));
  await Promise.allSettled(hosts.map((h) => h.close()));
  await NativeSessionHost.shutdownIdleWorkers();
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      results,
      failure,
      boundary:
        'Ordinary Studio project session + process + derived observation; no Electron interaction or embedded Player qualification.',
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} physical Studio save ${output}`);
if (failure) throw Error(failure);
