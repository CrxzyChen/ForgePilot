import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

export async function checkPhysicsPrefabProject(options: {
  root: string;
  dimension: '2d' | '3d';
  scene: SceneDocument;
  binary: string;
  player: string;
  output: string;
}) {
  const { root, dimension, binary, player, output } = options;
  const scenePath = join(root, 'scenes/main.game.json');
  const scriptPath = join(root, 'scripts/physical.ts');
  const manifestPath = join(root, 'scripts/runtime.json');
  const originals = [
    readFileSync(scenePath),
    readFileSync(scriptPath),
    readFileSync(manifestPath),
  ];
  const manifest = JSON.parse(originals[2]!.toString());
  const scene = structuredClone(options.scene);
  const prefab = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'asset:body',
    name: 'Physical body',
    rootObjectIds: ['fixture:body'],
    objects: [structuredClone(scene.objects[0]!)],
  };
  prefab.objects[0]!.components.find(
    (c) => c.type === `physics:rigidbody${dimension}`,
  )!.data.velocity = dimension === '2d' ? { x: 0, y: 0 } : { x: 0, y: 0, z: 0 };
  manifest.prefabs = ['prefabs/body.prefab.json'];
  manifest.physics_prefabs = 'native-physics-prefabs/1';
  const axes = dimension === '2d' ? [0, 0] : [0, 0, 0];
  const prefix = `${dimension}-prefab`;
  const script = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.instantiatePhysicsPrefab||!ctx.destroyPhysicsObject||!ctx.commandPhysics||!ctx.queryPhysicsSnapshot)throw Error('birth capability missing');
 const hits=ctx.queryPhysicsSnapshot({kind:'overlap',dimension:'${dimension}',position:${JSON.stringify(axes)},shape:{kind:'box',halfExtents:${JSON.stringify(axes.map(() => 80))}},limit:4,filter:{includeSensors:true}}).hits.map(h=>h.body).sort();
 const alive=ctx.tick>0&&ctx.tick<=4||ctx.tick>6;
 if(hits.includes('fixture:new')!==alive)throw Error('birth/removal visibility');
 if(ctx.tick===0||ctx.tick===6){
  const map=ctx.instantiatePhysicsPrefab({prefab:'asset:body',instance:'fixture:new',translation:${JSON.stringify(axes.map((_, i) => (i === 0 ? 5 : 0)))}});
  if(map['fixture:body']!=='fixture:new')throw Error('semantic remap');
 }else if(ctx.tick===1)ctx.commandPhysics({dimension:'${dimension}',commands:[{kind:'impulse',body:'fixture:new',value:${JSON.stringify(axes.map((_, i) => (i === 0 ? 2 : 0)))}}]});
 else if(ctx.tick===4)ctx.destroyPhysicsObject('fixture:new');
 if(ctx.tick===1||ctx.tick===3){
  const x=ctx.readField('fixture:new','instance:t','/position/x');
  const expected=ctx.tick===1?5.1:5.1+2/60;
  if(typeof x!=='number'||Math.abs(x-expected)>0.00002)throw Error('newborn impulse displacement '+x);
 }
 ctx.setState({tick:ctx.tick,hits});
}});`;
  const keys = [...options.scene.objects.map((o) => o.id), 'fixture:new']
    .sort()
    .map((object) => ({ object, component: 'instance:t' }));
  const hash = (bytes: Buffer | string) =>
    createHash('sha256').update(bytes).digest('hex');
  try {
    mkdirSync(join(root, 'prefabs'), { recursive: true });
    writeFileSync(
      join(root, 'prefabs/body.prefab.json'),
      JSON.stringify(prefab),
    );
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(
      join(output, `${prefix}-manifest.json`),
      JSON.stringify(manifest),
    );
    writeFileSync(
      join(output, `${prefix}-prefab.json`),
      JSON.stringify(prefab),
    );
    writeFileSync(scenePath, JSON.stringify(scene));
    writeFileSync(scriptPath, script);
    writeFileSync(join(output, `${prefix}-scene.json`), JSON.stringify(scene));
    writeFileSync(join(output, `${prefix}-script.ts`), script);
    const typed = spawnSync(
      process.execPath,
      [
        resolve('node_modules/typescript/bin/tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--module',
        'commonjs',
        join(root, 'scripts/game-sdk.d.ts'),
        scriptPath,
      ],
      { windowsHide: true, encoding: 'utf8', timeout: 30000 },
    );
    const typeLog = `${typed.stdout ?? ''}\n${typed.stderr ?? ''}`;
    writeFileSync(join(output, `${prefix}-types.txt`), typeLog);
    assert.equal(typed.status, 0, String(typed.error ?? typeLog));
    const runs = [];
    for (const batch of [1, 8]) {
      const session = await NativeProjectSession.open(root, binary, {
        observe: true,
      });
      try {
        for (let tick = 0; tick < 8; tick += batch) {
          const receipt = await session.advance(
            Array.from({ length: batch }, () => []),
          );
          assert.equal(receipt.failure, null, JSON.stringify(receipt.failure));
        }
        const observed = await session.observeNative(keys);
        for (const row of observed.components) {
          assert(row.component);
        }
        writeFileSync(
          join(output, `${prefix}-batch-${batch}.json`),
          JSON.stringify(observed),
        );
        runs.push({ batch, pid: session.pid, components: observed.components });
      } finally {
        await session.close();
      }
    }
    assert.notEqual(runs[0]!.pid, runs[1]!.pid);
    assert.deepEqual(runs[0]!.components, runs[1]!.components);
    const payload = prepareNativePlayerPackage(
      root,
      { id: 'fixture:project', name: 'Physics Lifecycle', version: '1.0.0' },
      'scenes/main.game.json',
      'test',
    ).payload;
    const payloadPath = join(output, `${prefix}-payload.json`);
    const requestPath = join(output, `${prefix}-request.json`);
    const observationPath = join(output, `${prefix}-player.json`);
    writeFileSync(payloadPath, JSON.stringify(payload));
    writeFileSync(requestPath, JSON.stringify({ ticks: 8, inputs: [] }));
    const child = spawnSync(
      player,
      [
        '--package',
        payloadPath,
        '--observe-runtime',
        observationPath,
        '--request',
        requestPath,
      ],
      {
        cwd: output,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 45000,
        env: {
          NODE_ENV: 'test',
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          PATH: join(process.env.SystemRoot!, 'System32'),
        },
      },
    );
    const log = `${child.stdout ?? ''}\n${child.stderr ?? ''}`;
    writeFileSync(join(output, `${prefix}-player.txt`), log);
    assert.equal(child.status, 0, String(child.error ?? log));
    const observed = JSON.parse(readFileSync(observationPath, 'utf8'));
    assert.equal(observed.tick, 8);
    const transforms = (
      observed.components as Array<
        [{ object: string; component: string }, unknown]
      >
    ).filter(([key]) => key.component === 'instance:t');
    assert.deepEqual(
      transforms,
      runs[0]!.components
        .filter((row) => row.component !== null)
        .map((row) => [row.key, row.component]),
    );
    return {
      dimension,
      runs,
      playerPid: child.pid,
      sourceHashes: {
        scene: hash(readFileSync(scenePath)),
        manifest: hash(readFileSync(manifestPath)),
        prefab: hash(JSON.stringify(prefab)),
        script: hash(script),
      },
      payloadSha256: hash(readFileSync(payloadPath)),
      observationSha256: hash(readFileSync(observationPath)),
      logSha256: hash(log),
    };
  } finally {
    writeFileSync(scenePath, originals[0]!);
    writeFileSync(scriptPath, originals[1]!);
    writeFileSync(manifestPath, originals[2]!);
  }
}
