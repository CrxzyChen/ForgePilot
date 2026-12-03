import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

/** Fixed full-scale physical world; inactive navigation agents remain admitted.
 * Behavior variants deliberately change authored geometry, never reduce body,
 * character or agent counts. They are separate from performance qualification.
 */
export async function checkMotionCharacterVariants(
  output: string,
  runtime: string,
  player: string,
  files: string[],
) {
  const results = [];
  for (const mode of ['idle', 'slide', 'jump', 'climb', 'steep'] as const) {
    console.log('R14 32-character variant', mode);
    const fixture = createMotionFixture(output, 'characters-' + mode);
    const manifest = JSON.parse(
      readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'),
    );
    manifest.physics.version = 'native-scene-physics/2';
    manifest.physics.layers.forEach((layer: { restitution: number }) => {
      layer.restitution = 0;
    });
    writeFileSync(
      join(fixture.root, 'scripts/runtime.json'),
      JSON.stringify(manifest),
    );
    const scene = JSON.parse(
      readFileSync(join(fixture.root, fixture.scenes[1]!), 'utf8'),
    ) as SceneDocument;
    const slope = mode === 'climb' || mode === 'steep';
    const degrees = mode === 'steep' ? 60 : mode === 'climb' ? 20 : 0;
    const angle = (degrees * Math.PI) / 180;
    const startX = slope ? 0.5 : 0;
    const startY = slope
      ? Math.tan(angle) * startX + 0.5 + 0.36 / Math.cos(angle)
      : 0.76;
    const floor = scene.objects[112]!;
    const floorTransform = floor.components.find(
      (c) => c.type === 'core:transform3d',
    )!.data;
    floorTransform.position = { x: 0, y: slope ? 0 : -0.1, z: 0 };
    floorTransform.rotation = { x: 0, y: 0, z: degrees };
    floor.components.find((c) => c.type === 'physics:collider3d')!.data.size = {
      x: 40,
      y: 0.2,
      z: 40,
    };
    const wall = scene.objects[96]!;
    wall.components.find((c) => c.type === 'core:transform3d')!.data.position =
      { x: slope ? 40 : 1, y: 1, z: 0 };
    wall.components.find((c) => c.type === 'physics:collider3d')!.data.size = {
      x: 0.2,
      y: 4,
      z: 40,
    };
    const starts = Array.from({ length: 32 }, (_, index) => ({
      x: startX,
      y: startY,
      // The selected solver's admitted poses are f32. Use exact representable
      // authored coordinates so idle equality measures movement, not conversion.
      z: Math.fround(-18.6 + 1.2 * index),
    }));
    for (let index = 64; index < 96; index++)
      scene.objects[index]!.components.find(
        (c) => c.type === 'core:transform3d',
      )!.data.position = starts[index - 64]!;
    writeFileSync(
      join(fixture.root, fixture.scenes[1]!),
      JSON.stringify(scene),
    );
    const scriptPath = join(fixture.root, 'scripts/motion-3d.ts');
    const code = `import {defineSystem,type SemanticId} from '@aigame/sdk';
const mode=String('${mode}');const slope=mode==='climb'||mode==='steep';
export const update=defineSystem({onFixedUpdate(ctx){
 if(!ctx.moveCharacter||!ctx.readCharacterMovement)throw Error('character SDK unavailable');
 const prior=(ctx.getState()||{}) as {walls?:string[]};const walls=prior.walls||[];
 for(let index=64;index<96;index++){
  const id=('motion:body-'+String(index).padStart(3,'0')) as SemanticId;
  const last=ctx.readCharacterMovement(id);
  if(ctx.tick===0&&last!==null)throw Error('initial result');
  if(mode==='idle'&&last!==null)throw Error('idle result');
  if(mode==='slide'&&ctx.tick>0){
   if(!last||!last.grounded||last.snapshotTick!==ctx.tick)throw Error('grounded '+id);
   if(last.collisions.includes('motion:body-096')&&!walls.includes(id))walls.push(id);
   if(ctx.tick===119&&!walls.includes(id))throw Error('wall missing '+id);
  }
  if(mode==='jump'&&ctx.tick===1&&(!last||last.grounded||last.translation[1]<.9))throw Error('departure '+id);
  if(slope&&ctx.tick===1){
   if(!last||!last.collisions.includes('motion:body-112'))throw Error('slope missing '+id+' '+JSON.stringify(last));
   if(mode==='climb'&&(last.translation[0]<.5||last.translation[1]<.15))throw Error('climb '+id+' '+JSON.stringify(last));
   if(mode==='steep'&&last.translation[0]>.05)throw Error('steep '+id+' '+JSON.stringify(last));
  }
  if(mode==='slide')ctx.moveCharacter({body:id,translation:[.02,-.1,.01]});
  if(mode==='jump'&&ctx.tick===0)ctx.moveCharacter({body:id,translation:[0,1,0]});
  if(slope&&ctx.tick===0)ctx.moveCharacter({body:id,translation:[1,-.05,0]});
 }
 ctx.setState({mode:'${mode}',tick:ctx.tick,walls});
}});\n`;
    writeFileSync(scriptPath, code);
    files.push(...fixture.files);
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
        join(fixture.root, 'scripts/game-sdk.d.ts'),
        scriptPath,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    const typedPath = join(output, `characters-${mode}-typed.json`);
    writeFileSync(
      typedPath,
      JSON.stringify({
        exit: typed.status,
        stdout: typed.stdout,
        stderr: typed.stderr,
      }),
    );
    files.push(typedPath);
    assert.equal(typed.status, 0, typed.stdout + typed.stderr);
    const definition = prepareNativeProjectDefinition(fixture.root);
    assert.equal(definition.command.physics!.world.bodies.length, 256);
    assert.equal(definition.command.navigation!.agents.length, 64);
    const keys = Array.from({ length: 32 }, (_, index) => ({
      object: motionBodyId(index + 64),
      component: 'instance:t',
    }));
    const runs = [];
    for (const batch of [1, 8]) {
      const session = await NativeProjectSession.open(fixture.root, runtime, {
        observe: false,
        render: false,
      });
      const trace = [];
      try {
        for (let tick = 0; tick < 120; tick += batch) {
          const receipt = await session.advance(
            Array.from({ length: batch }, () => []),
          );
          trace.push(receipt);
          assert.equal(receipt.failure, null, JSON.stringify(receipt.failure));
        }
        const observation = await session.observeNative(keys);
        assert.equal(observation.components.length, 32);
        for (let index = 0; index < 32; index++) {
          const value = observation.components[index]!.component!.value;
          assert(value && typeof value === 'object' && 'position' in value);
          const position = value.position as {
            x: number;
            y: number;
            z: number;
          };
          assert([position.x, position.y, position.z].every(Number.isFinite));
          const start = starts[index]!;
          if (mode === 'slide') {
            assert(
              position.x > 0.5 && position.x <= 0.67,
              JSON.stringify(position),
            );
            assert(
              position.z > start.z + 1 && position.z < start.z + 1.3,
              JSON.stringify(position),
            );
            assert(
              position.y > 0.7 && position.y < 0.8,
              JSON.stringify(position),
            );
          } else if (slope) {
            if (mode === 'climb')
              assert(
                position.x >= start.x + 0.5 && position.y >= start.y + 0.15,
                JSON.stringify(position),
              );
            else assert(position.x <= start.x + 0.05, JSON.stringify(position));
          } else {
            assert.equal(position.x, start.x);
            assert.equal(position.z, start.z);
            assert(
              Math.abs(position.y - (start.y + (mode === 'jump' ? 1 : 0))) <
                0.00001,
              JSON.stringify(position),
            );
          }
        }
        runs.push({ batch, components: observation.components });
      } finally {
        await session.close();
        assert.equal(session.transportResidency.childProcesses, 0);
        const tracePath = join(
          output,
          `characters-${mode}-batch-${batch}.json`,
        );
        writeFileSync(tracePath, JSON.stringify(trace));
        files.push(tracePath);
      }
    }
    assert.deepEqual(runs[0]!.components, runs[1]!.components);
    const { payload } = prepareNativePlayerPackage(
      fixture.root,
      { id: 'fixture:r14-characters', name: '32 Characters', version: '1' },
      fixture.scenes[1]!,
      '0.4.0-preview.1',
    );
    const packagePath = join(output, `characters-${mode}-package.json`);
    const requestPath = join(output, `characters-${mode}-request.json`);
    const playerPath = join(output, `characters-${mode}-player.json`);
    writeFileSync(packagePath, JSON.stringify(payload));
    writeFileSync(requestPath, JSON.stringify({ ticks: 120, inputs: [] }));
    const child = spawnSync(
      player,
      [
        '--package',
        packagePath,
        '--observe-runtime',
        playerPath,
        '--request',
        requestPath,
      ],
      {
        cwd: output,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 60000,
        env: {
          NODE_ENV: 'test',
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          PATH: join(process.env.SystemRoot!, 'System32'),
        },
      },
    );
    const log = join(output, `characters-${mode}-player-run.json`);
    writeFileSync(
      log,
      JSON.stringify({
        exit: child.status,
        error: child.error?.message,
        stdout: child.stdout,
        stderr: child.stderr,
      }),
    );
    files.push(log, packagePath, requestPath, ...fixture.files);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    files.push(playerPath);
    const observed = JSON.parse(readFileSync(playerPath, 'utf8'));
    assert.equal(observed.tick, 120);
    const transforms = observed.components.filter(
      ([key]: [{ object: string; component: string }]) =>
        key.component === 'instance:t' &&
        keys.some((wanted) => wanted.object === key.object),
    );
    assert.deepEqual(
      transforms,
      runs[0]!.components.map((row) => [row.key, row.component]),
    );
    results.push({
      mode,
      bodies: 256,
      characters: 32,
      admittedNavigationAgents: 64,
      runs,
      actualPlayerMatches: true,
      performance: 'NOT_QUALIFIED',
    });
  }
  return results;
}
