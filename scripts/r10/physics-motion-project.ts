import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

/** Ordinary authoring and package path, with a stationary control to detect SDK no-ops. */
export async function checkPhysicsMotionProject(options: {
  root: string;
  dimension: '2d' | '3d';
  scene: SceneDocument;
  binary: string;
  player: string;
  output: string;
  capsule?: boolean;
}) {
  const { root, dimension, binary, player, output } = options;
  const scenePath = join(root, 'scenes/main.game.json');
  const scriptPath = join(root, 'scripts/physical.ts');
  const originals = [readFileSync(scenePath), readFileSync(scriptPath)];
  const scene = structuredClone(options.scene);
  const body = scene.objects.find((o) => o.id === 'fixture:body')!;
  const rigid = body.components.find(
    (c) => c.type === `physics:rigidbody${dimension}`,
  )!;
  const axes = dimension === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
  rigid.data.velocity = Object.fromEntries(axes.map((axis) => [axis, 0]));
  if (options.capsule) {
    assert.equal(dimension, '3d');
    const collider = body.components.find(
      (c) => c.type === 'physics:collider3d',
    )!;
    collider.data.shape = 'capsule';
    collider.data.size = { x: 0.5, y: 2, z: 0.5 };
    collider.data.offset = { x: 0, y: 0, z: 0 };
    body.components.find((c) => c.type === 'core:transform3d')!.data.rotation =
      { x: 0, y: 0, z: 0 };
  }
  const keys = scene.objects.map((o) => ({
    object: o.id,
    component: 'instance:t',
  }));
  const results = [];
  const hash = (bytes: Buffer | string) =>
    createHash('sha256').update(bytes).digest('hex');
  try {
    writeFileSync(scenePath, JSON.stringify(scene));
    for (const mode of ['idle', 'velocity', 'impulse'] as const) {
      const prefix = `${dimension}-${options.capsule ? 'capsule-' : ''}motion-${mode}`;
      const expectedX = mode === 'idle' ? 0.1 : 2.1;
      const script = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.commandPhysics)throw Error('motion capability missing');
 ${
   options.capsule
     ? `if(!ctx.queryPhysicsSnapshot)throw Error('query capability missing');
 const x=ctx.readField('fixture:body','instance:t','/position/x');
 if(typeof x!=='number')throw Error('position');
 const hits=ctx.queryPhysicsSnapshot({kind:'ray',dimension:'3d',origin:[x,3,0],direction:[0,-1,0],distance:4,limit:1}).hits;
 if(hits.length!==1||hits[0].body!=='fixture:body'||Math.abs(hits[0].distance-2)>.00001)throw Error('capsule geometry');`
     : ''
 }
 ${mode === 'idle' ? '' : `if(ctx.tick===0)ctx.commandPhysics({dimension:'${dimension}',commands:[{kind:'${mode}',body:'fixture:body',value:${JSON.stringify(axes.map((_, i) => (i === 0 ? (mode === 'impulse' ? 2 : 1) : 0)))}}]});`}
 ctx.setState({tick:ctx.tick,mode:'${mode}'});
}});`;
      writeFileSync(scriptPath, script);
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
      writeFileSync(
        join(output, `${prefix}-scene.json`),
        JSON.stringify(scene),
      );
      writeFileSync(join(output, `${prefix}-script.ts`), script);
      const runs = [];
      for (const batch of [1, 8]) {
        const session = await NativeProjectSession.open(root, binary, {
          observe: true,
        });
        try {
          const initial = await session.observeNative(keys);
          const initialValue = initial.components.find(
            (row) => row.key.object === body.id,
          )!.component!.value as { position: { x: number } };
          assert.equal(initialValue.position.x, Math.fround(0.1));
          for (let tick = 0; tick < 120; tick += batch) {
            const receipt = await session.advance(
              Array.from({ length: batch }, () => []),
            );
            assert.equal(
              receipt.failure,
              null,
              JSON.stringify(receipt.failure),
            );
          }
          const observed = await session.observeNative(keys);
          const value = observed.components.find(
            (row) => row.key.object === body.id,
          )!.component!.value as { position: { x: number } };
          writeFileSync(
            join(output, `${prefix}-batch-${batch}.json`),
            JSON.stringify(observed),
          );
          assert(
            Math.abs(value.position.x - expectedX) <= 0.00002,
            `${prefix}: ${value.position.x} != ${expectedX}`,
          );
          runs.push({
            batch,
            pid: session.pid,
            x: value.position.x,
            components: observed.components,
          });
        } finally {
          await session.close();
        }
      }
      assert.notEqual(runs[0]!.pid, runs[1]!.pid);
      assert.deepEqual(runs[0]!.components, runs[1]!.components);
      const payload = prepareNativePlayerPackage(
        root,
        { id: 'fixture:project', name: 'Physics Motion', version: '1.0.0' },
        'scenes/main.game.json',
        'test',
      ).payload;
      const payloadPath = join(output, `${prefix}-payload.json`);
      if (options.capsule) {
        assert.deepEqual(
          payload.runtime.native.program.physics!.world.bodies[0]!.shape,
          { kind: 'capsule', half_height: 0.75, radius: 0.25 },
        );
      }
      const requestPath = join(output, `${prefix}-request.json`);
      const observationPath = join(output, `${prefix}-player.json`);
      writeFileSync(payloadPath, JSON.stringify(payload));
      writeFileSync(requestPath, JSON.stringify({ ticks: 120, inputs: [] }));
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
      assert.equal(observed.tick, 120);
      const transforms = (
        observed.components as Array<
          [{ object: string; component: string }, unknown]
        >
      ).filter(([key]) => key.component === 'instance:t');
      assert.deepEqual(
        transforms,
        runs[0]!.components.map((row) => [row.key, row.component]),
      );
      results.push({
        dimension,
        shape: options.capsule ? 'capsule' : 'box',
        mode,
        expectedX,
        runs,
        playerPid: child.pid,
        sourceHashes: {
          scene: hash(readFileSync(scenePath)),
          script: hash(script),
        },
        payloadSha256: hash(readFileSync(payloadPath)),
        observationSha256: hash(readFileSync(observationPath)),
        logSha256: hash(log),
      });
    }
  } finally {
    writeFileSync(scenePath, originals[0]!);
    writeFileSync(scriptPath, originals[1]!);
  }
  return results;
}
