import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

/** Scene-authored capsule, floor and wall; actual SDK consumption in fresh hosts and Player. */
export async function checkPhysicsCharacterProject(options: {
  root: string;
  scene: SceneDocument;
  binary: string;
  player: string;
  output: string;
}) {
  const { root, binary, player, output } = options;
  const scenePath = join(root, 'scenes/main.game.json');
  const scriptPath = join(root, 'scripts/physical.ts');
  const originals = [readFileSync(scenePath), readFileSync(scriptPath)];
  const scene = structuredClone(options.scene);
  const body = scene.objects.find((o) => o.id === 'fixture:body')!;
  const floor = scene.objects.find((o) => o.id === 'fixture:fixed')!;
  const wall = scene.objects.find((o) => o.id === 'fixture:sensor')!;
  for (const [object, position, size] of [
    [body, { x: 0, y: 0.76, z: 0 }, { x: 0.5, y: 1.5, z: 0.5 }],
    [floor, { x: 0, y: -0.1, z: 0 }, { x: 20, y: 0.2, z: 20 }],
    [wall, { x: 1, y: 1, z: 0 }, { x: 0.2, y: 4, z: 10 }],
  ] as const) {
    const transform = object.components.find(
      (c) => c.type === 'core:transform3d',
    )!;
    transform.data = {
      position,
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    };
    const collider = object.components.find(
      (c) => c.type === 'physics:collider3d',
    )!;
    collider.data = {
      ...collider.data,
      shape: object === body ? 'capsule' : 'box',
      size,
      offset: { x: 0, y: 0, z: 0 },
      isTrigger: false,
      layer: 'solid',
    };
  }
  const rigid = body.components.find((c) => c.type === 'physics:rigidbody3d')!;
  rigid.data = {
    ...rigid.data,
    bodyType: 'kinematic',
    mass: 1,
    gravityScale: 0,
    velocity: { x: 0, y: 0, z: 0 },
  };
  const keys = scene.objects.map((o) => ({
    object: o.id,
    component: 'instance:t',
  }));
  const hash = (bytes: string | Buffer) =>
    createHash('sha256').update(bytes).digest('hex');
  const results = [];
  try {
    writeFileSync(scenePath, JSON.stringify(scene));
    for (const mode of ['idle', 'slide', 'jump', 'climb', 'steep'] as const) {
      const slope = mode === 'climb' || mode === 'steep';
      let startY = 0.76;
      if (slope) {
        const degrees = mode === 'climb' ? 20 : 60;
        const angle = (degrees * Math.PI) / 180;
        startY = -Math.tan(angle) + 0.5 + 0.36 / Math.cos(angle);
        body.components.find(
          (c) => c.type === 'core:transform3d',
        )!.data.position = { x: -1, y: startY, z: 0 };
        const floorTransform = floor.components.find(
          (c) => c.type === 'core:transform3d',
        )!;
        floorTransform.data.position = { x: 0, y: 0, z: 0 };
        floorTransform.data.rotation = { x: 0, y: 0, z: degrees };
        floor.components.find(
          (c) => c.type === 'physics:collider3d',
        )!.data.size = { x: 10, y: 0.2, z: 10 };
        wall.components.find(
          (c) => c.type === 'core:transform3d',
        )!.data.position = { x: 40, y: 1, z: 0 };
      }
      writeFileSync(scenePath, JSON.stringify(scene));
      const prefix = `3d-character-${mode}`;
      const script = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 const mode=String('${mode}');
 if(!ctx.moveCharacter || !ctx.readCharacterMovement)throw Error('character SDK missing');
 const last=ctx.readCharacterMovement('fixture:body');
 if(ctx.tick===0 && last!==null)throw Error('initial result');
 if(mode==='slide' && ctx.tick>0){
   if(!last || !last.grounded || last.snapshotTick!==ctx.tick)throw Error('grounded result');
   const prior=ctx.getState() as {wallSeen?:boolean}|null;
   const wallSeen=Boolean(prior?.wallSeen)||last.collisions.includes('fixture:sensor');
   if(ctx.tick===119 && !wallSeen)throw Error('wall never encountered');
   ctx.setState({mode,tick:ctx.tick,wallSeen});
 }
 if(mode==='jump' && ctx.tick===1 && (!last || last.grounded || last.translation[1]<.9))throw Error('departure');
 if(mode==='idle' && last!==null)throw Error('idle result');
 if(mode==='slide')ctx.moveCharacter({body:'fixture:body',translation:[.02,-.1,.01]});
 if(mode==='jump' && ctx.tick===0)ctx.moveCharacter({body:'fixture:body',translation:[0,1,0]});
 ${
   slope
     ? `if(ctx.tick===0)ctx.moveCharacter({body:'fixture:body',translation:[1,-.05,0]});
 if(ctx.tick===1){
   if(!last || !last.collisions.includes('fixture:fixed'))throw Error('slope contact');
   if(mode==='climb' && (last.translation[0]<.5 || last.translation[1]<.15))throw Error('climb');
   if(mode==='steep' && last.translation[0]>.05)throw Error('steep blocked');
 }`
     : ''
 }
 if(mode!=='slide' || ctx.tick===0)ctx.setState({mode,tick:ctx.tick});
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
      assert.equal(
        typed.status,
        0,
        String(typed.error ?? `${typed.stdout}\n${typed.stderr}`),
      );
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
          const position = (
            observed.components.find((r) => r.key.object === body.id)!
              .component!.value as {
              position: { x: number; y: number; z: number };
            }
          ).position;
          if (mode === 'slide') {
            assert(
              position.x > 0.5 && position.x <= 0.67,
              JSON.stringify(position),
            );
            assert(
              position.z > 1 && position.z < 1.3,
              JSON.stringify(position),
            );
            assert(
              position.y > 0.7 && position.y < 0.8,
              JSON.stringify(position),
            );
          } else if (slope) {
            if (mode === 'climb') {
              assert(
                position.x >= -0.5 && position.y >= startY + 0.15,
                JSON.stringify(position),
              );
            } else {
              assert(position.x <= -0.95, JSON.stringify(position));
            }
          } else {
            assert.equal(position.x, 0);
            assert.equal(position.z, 0);
            assert(
              Math.abs(position.y - (mode === 'jump' ? 1.76 : 0.76)) < 0.00001,
              JSON.stringify(position),
            );
          }
          writeFileSync(
            join(output, `${prefix}-batch-${batch}.json`),
            JSON.stringify(observed),
          );
          runs.push({
            batch,
            pid: session.pid,
            position,
            components: observed.components,
          });
        } finally {
          await session.close();
        }
      }
      assert.notEqual(runs[0]!.pid, runs[1]!.pid);
      assert.deepEqual(runs[0]!.components, runs[1]!.components);
      const { payload } = prepareNativePlayerPackage(
        root,
        { id: 'fixture:project', name: 'Physics Character', version: '1.0.0' },
        'scenes/main.game.json',
        'test',
      );
      const payloadPath = join(output, `${prefix}-payload.json`);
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
        runs[0]!.components.map((r) => [r.key, r.component]),
      );
      results.push({
        mode,
        runs,
        playerPid: child.pid,
        sceneSha256: hash(readFileSync(scenePath)),
        scriptSha256: hash(script),
        payloadSha256: hash(readFileSync(payloadPath)),
        observationSha256: hash(readFileSync(observationPath)),
      });
    }
  } finally {
    writeFileSync(scenePath, originals[0]!);
    writeFileSync(scriptPath, originals[1]!);
  }
  return results;
}
