import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

export async function checkPhysicsDestroyProject(options: {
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
  const originals = [readFileSync(scenePath), readFileSync(scriptPath)];
  const scene = structuredClone(options.scene);
  scene.objects.push({
    id: 'fixture:visual',
    name: 'Child',
    enabled: true,
    parentId: 'fixture:body',
    order: 0,
    components: [],
  });
  const axes = dimension === '2d' ? [0, 0] : [0, 0, 0];
  const prefix = `${dimension}-destroy`;
  const script = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.destroyPhysicsObject||!ctx.queryPhysicsSnapshot)throw Error('lifecycle capability missing');
 const hits=ctx.queryPhysicsSnapshot({kind:'overlap',dimension:'${dimension}',position:${JSON.stringify(axes)},shape:{kind:'box',halfExtents:${JSON.stringify(axes.map(() => 80))}},limit:3,filter:{includeSensors:true}}).hits.map(h=>h.body).sort();
 const expected=ctx.tick<=4?['fixture:body','fixture:fixed','fixture:sensor']:ctx.tick<=6?['fixture:fixed','fixture:sensor']:['fixture:sensor'];
 if(JSON.stringify(hits)!==JSON.stringify(expected))throw Error('stale/missing solver body '+JSON.stringify(hits));
 if(ctx.tick>4&&(ctx.queryObjects().includes('fixture:body')||ctx.queryObjects().includes('fixture:visual')))throw Error('subtree survived');
 if(ctx.tick===4)ctx.destroyPhysicsObject('fixture:body');
 if(ctx.tick===6)ctx.destroyPhysicsObject('fixture:fixed');
 ctx.setState({tick:ctx.tick,hits});
}});`;
  const keys = options.scene.objects.map((o) => ({
    object: o.id,
    component: 'instance:t',
  }));
  const hash = (bytes: Buffer | string) =>
    createHash('sha256').update(bytes).digest('hex');
  try {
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
          if (row.key.object === 'fixture:sensor') assert(row.component);
          else assert.equal(row.component, null);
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
    assert(
      !observed.components.some(([key]: [{ object: string }]) =>
        ['fixture:body', 'fixture:fixed', 'fixture:visual'].includes(
          key.object,
        ),
      ),
    );
    return {
      dimension,
      runs,
      playerPid: child.pid,
      sourceHashes: {
        scene: hash(readFileSync(scenePath)),
        script: hash(script),
      },
      payloadSha256: hash(readFileSync(payloadPath)),
      observationSha256: hash(readFileSync(observationPath)),
      logSha256: hash(log),
    };
  } finally {
    writeFileSync(scenePath, originals[0]!);
    writeFileSync(scriptPath, originals[1]!);
  }
}
