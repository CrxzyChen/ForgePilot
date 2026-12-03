import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

export async function checkPhysicsPrefabHostSave(
  root: string,
  binary: string,
  output: string,
  dimension: '2d' | '3d',
) {
  const manifestPath = join(root, 'scripts/runtime.json');
  const scriptPath = join(root, 'scripts/physical.ts');
  const originals = [readFileSync(manifestPath), readFileSync(scriptPath)];
  const manifest = JSON.parse(originals[0]!.toString());
  const scene = JSON.parse(
    readFileSync(join(root, 'scenes/main.game.json'), 'utf8'),
  );
  const body = structuredClone(scene.objects[0]);
  const axes = dimension === '2d' ? [0, 0] : [0, 0, 0];
  body.components.find(
    (c: { type: string }) => c.type === `physics:rigidbody${dimension}`,
  ).data.velocity = Object.fromEntries(
    (dimension === '2d' ? ['x', 'y'] : ['x', 'y', 'z']).map((a) => [a, 0]),
  );
  const child = {
    id: 'fixture:child',
    name: 'Ordinary child',
    enabled: true,
    visible: true,
    parentId: body.id,
    order: 0,
    components: [
      structuredClone(
        body.components.find(
          (c: { type: string }) => c.type === `core:transform${dimension}`,
        ),
      ),
    ],
  };
  const prefab = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'asset:save-body',
    name: 'Save lifecycle',
    rootObjectIds: [body.id],
    objects: [body, child],
  };
  manifest.prefabs = ['prefabs/save-body.prefab.json'];
  manifest.physics_prefabs = 'native-physics-prefabs/1';
  const script = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 const hits=ctx.queryPhysicsSnapshot!({kind:'overlap',dimension:'${dimension}',position:${JSON.stringify(axes)},shape:{kind:'box',halfExtents:${JSON.stringify(axes.map(() => 80))}},limit:8,filter:{includeSensors:true}}).hits;
 if(hits.some(h=>h.body==='fixture:born')!==(ctx.tick%3!==0))throw Error('restored body visibility');
 if(ctx.tick%3===0){
  const map=ctx.instantiatePhysicsPrefab!({prefab:'asset:save-body',instance:'fixture:born',translation:${JSON.stringify(axes.map((_, i) => (i === 0 ? 5 : 0)))}});
  if(map['fixture:body']!=='fixture:born'||!map['fixture:child'].startsWith('fixture:born/'))throw Error('remapped child');
  ctx.setState({child:map['fixture:child'],random:ctx.randomU32()});
 }else if(ctx.tick%3===1){
  ctx.commandPhysics!({dimension:'${dimension}',commands:[{kind:'impulse',body:'fixture:born',value:${JSON.stringify(axes.map((_, i) => (i === 0 ? 2 : 0)))}}]});
  const state=ctx.getState() as {child:string};
  ctx.writeField(state.child,'instance:t','/position/x',ctx.tick);
 }else ctx.destroyPhysicsObject!('fixture:born');
}});`;
  const rows = [];
  mkdirSync(join(root, 'prefabs'), { recursive: true });
  writeFileSync(
    join(root, 'prefabs/save-body.prefab.json'),
    JSON.stringify(prefab),
  );
  writeFileSync(manifestPath, JSON.stringify(manifest));
  writeFileSync(scriptPath, script);
  const sources = { manifest, prefab, script, scene };
  writeFileSync(
    join(output, `${dimension}-prefab-save-fixture.json`),
    JSON.stringify(sources, null, 2),
  );
  try {
    const payload = prepareNativePlayerPackage(
      root,
      { id: 'fixture:prefab-save', name: 'Prefab save', version: '1.0.0' },
      'scenes/main.game.json',
      'test',
    ).payload;
    writeFileSync(
      join(output, `${dimension}-prefab-save-player.json`),
      JSON.stringify(payload),
    );
    for (const kind of ['direct', 'worker'] as const) {
      for (const tick of [1, 2, 3]) {
        const saveRoot = join(output, `${dimension}-${kind}-prefab-${tick}`);
        const store = new PlayerSaveStore(saveRoot, 'fixture:prefab-save');
        const active: Array<NativeProjectSession | NativeSessionHost> = [];
        const open = async () => {
          const session =
            kind === 'direct'
              ? await NativeProjectSession.open(root, binary, { observe: true })
              : await NativeSessionHost.open(root, binary, {
                  observe: true,
                  persistence: {
                    root: saveRoot,
                    gameId: 'fixture:prefab-save',
                  },
                });
          active.push(session);
          return session;
        };
        const save = async (
          session: NativeProjectSession | NativeSessionHost,
          slot: string,
        ) => {
          if (session instanceof NativeProjectSession)
            await session.savePersistent(store, slot);
          else await session.savePersistent(slot);
          const result = store.read(slot);
          assert.equal(result.status, 'loaded');
          return result;
        };
        try {
          const reference = await open(),
            writer = await open();
          for (const session of [reference, writer]) {
            const result = await session.advance(
              Array.from({ length: tick }, () => []),
            );
            assert.equal(result.failure, null, JSON.stringify(result.failure));
          }
          const checkpoint = await save(writer, 'saved');
          assert.deepEqual(checkpoint, await save(reference, 'reference'));
          await writer.close();
          const restored = await open();
          if (restored instanceof NativeProjectSession)
            await restored.loadPersistent(store, 'saved');
          else await restored.loadPersistent('saved');
          assert.equal(restored.tick, tick);
          assert.deepEqual(await save(restored, 'restored'), checkpoint);
          const keys = [{ object: 'fixture:born', component: 'instance:t' }];
          assert.deepEqual(
            (await restored.observe(keys)).components,
            (await reference.observe(keys)).components,
          );
          for (let step = 0; step < 9; step++) {
            for (const session of [reference, restored]) {
              const result = await session.advance([[]]);
              assert.equal(
                result.failure,
                null,
                JSON.stringify(result.failure),
              );
            }
            assert.deepEqual(
              await save(restored, 'restored'),
              await save(reference, 'reference'),
            );
            assert.deepEqual(
              (await restored.observe(keys)).components,
              (await reference.observe(keys)).components,
            );
          }
          rows.push({
            dimension,
            host: kind,
            savedTick: tick,
            finalTick: restored.tick,
            fixtureHash: createHash('sha256')
              .update(JSON.stringify(sources))
              .digest('hex'),
          });
        } finally {
          await Promise.allSettled(active.map((s) => s.close()));
        }
      }
    }
  } finally {
    writeFileSync(manifestPath, originals[0]!);
    writeFileSync(scriptPath, originals[1]!);
  }
  return rows;
}
