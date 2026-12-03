import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

mkdirSync('artifacts/engine-functional/r14-navigation-states', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-navigation-states/run-'),
);
const runtime = resolve(process.argv[2] ?? 'target/release/game-runtime.exe');
const player = resolve(process.argv[3] ?? 'target/release/ai-game-player.exe');
const files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}

await runEngineGate(
  'R14',
  'r14-navigation-scenarios/1',
  'navigation-states',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  ['outside', 'unreachable'].map((mode) => ({
    id: 'actual-64-agent-' + mode + '-sdk-and-player',
    async run() {
      const fixture = createMotionFixture(output, mode);
      const manifestPath = join(fixture.root, 'scripts/runtime.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      manifest.physics.version = 'native-scene-physics/2';
      manifest.physics.layers.forEach((layer: { restitution: number }) => {
        layer.restitution = 0;
      });
      writeFileSync(manifestPath, JSON.stringify(manifest));
      const source = join(fixture.root, 'scripts/motion-3d.ts');
      let code = readFileSync(source, 'utf8').replace(
        '[-16+3*(index%8)+1.5,.1,-16+3*Math.floor(index/8)]',
        mode === 'outside'
          ? '[100,.1,-16+3*Math.floor(index/8)]'
          : '[12+(index%8),.1,-16+3*Math.floor(index/8)]',
      );
      if (mode === 'unreachable') {
        // Reachability negative only: 16 explicit adjacent overlay pieces divide
        // the full source at x=10. Keep all 256 physical bodies and fixed walls.
        // This does not replace the original performance/crossing fixture.
        code = code
          .replace('[0,30,90,120].includes(ctx.tick)', 'ctx.tick===0')
          .replace(
            'min:[9.75,0,-15.25+2*index],max:[10.25,2,-14.75+2*index]',
            'min:[9.75,0,-20+2.5*index],max:[10.25,2,-17.5+2.5*index]',
          );
      }
      code = code.replace(
        '  state.arrived=arrived;',
        `
  for(let i=0;i<64;i++){
    const body=('motion:body-'+String(i).padStart(3,'0')) as SemanticId;
    const x=Number(ctx.readField(body,'instance:t','/position/x')),y=Number(ctx.readField(body,'instance:t','/position/y')),z=Number(ctx.readField(body,'instance:t','/position/z'));
    if(![x,y,z].every(Number.isFinite))throw Error('nonfinite pose');
    for(let wall=0;wall<16;wall++){const dx=Math.max(Math.abs(x-10)-.25,0),dz=Math.max(Math.abs(z-(-15+2*wall))-.25,0);if(dx*dx+dz*dz<.245*.245)throw Error('physical wall penetration');}
    if(ctx.tick===127){const r=ctx.readNavigation(('agent:'+i) as SemanticId);if(r?.status!=='${mode}'||r.following!=='Stopped'||r.error!==null)throw Error('incorrect terminal '+JSON.stringify({i,r}));}
  }
  state.arrived=arrived;`,
      );
      writeFileSync(source, code);
      const typed = spawnSync(
        process.execPath,
        [
          resolve('node_modules/typescript/bin/tsc'),
          '--strict',
          '--noEmit',
          '--target',
          'ES2022',
          '--module',
          'commonjs',
          '--skipLibCheck',
          join(fixture.root, 'scripts/game-sdk.d.ts'),
          source,
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 30000 },
      );
      raw('typecheck-' + mode, {
        exit: typed.status,
        stdout: typed.stdout,
        stderr: typed.stderr,
      });
      assert.equal(typed.status, 0, typed.stdout + typed.stderr);
      const definition = prepareNativeProjectDefinition(fixture.root);
      assert.equal(definition.command.physics!.world.bodies.length, 256);
      assert.equal(definition.command.navigation!.agents.length, 64);
      assert.equal(definition.command.components.length, 768);
      files.push(...fixture.files);
      const session = await NativeProjectSession.open(fixture.root, runtime, {
        render: false,
        observeSdkAccess: true,
      });
      try {
        for (let tick = 0; tick < 128; tick += 8) {
          const result = await session.advance(
            Array.from({ length: 8 }, () => []),
          );
          raw('sdk-' + mode + '-' + tick, result);
          assert.equal(result.failure, null, JSON.stringify(result.failure));
        }
        const observed = await session.observeNative(
          Array.from({ length: 256 }, (_, i) => ({
            object: motionBodyId(i),
            component: 'instance:t',
          })),
        );
        raw('sdk-observation-' + mode, observed);
        const packagePath = join(fixture.root, 'states-package.json');
        writeFileSync(
          packagePath,
          JSON.stringify(
            prepareNativePlayerPackage(
              fixture.root,
              {
                id: 'fixture:r14-states',
                name: 'Navigation states',
                version: '1',
              },
              fixture.scenes[1]!,
              '0.4.0-preview.1',
            ).payload,
          ),
        );
        files.push(packagePath);
        const request = raw('request-' + mode, { ticks: 128, inputs: [] });
        const observationPath = join(output, 'player-' + mode + '.json');
        const child = spawnSync(
          player,
          [
            '--package',
            packagePath,
            '--observe-runtime',
            observationPath,
            '--request',
            request,
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 120000,
            maxBuffer: 8 * 1024 ** 2,
          },
        );
        raw('player-process-' + mode, {
          exit: child.status,
          error: child.error?.message,
          stdout: child.stdout,
          stderr: child.stderr,
        });
        assert.equal(child.error, undefined);
        assert.equal(child.status, 0, child.stdout + child.stderr);
        files.push(observationPath);
        const result = JSON.parse(readFileSync(observationPath, 'utf8'));
        assert.deepEqual(
          result.components.filter(
            ([key]: [{ component: string }]) => key.component === 'instance:t',
          ),
          observed.components.map((row) => [row.key, row.component]),
        );
        return {
          bodies: 256,
          characters: 32,
          agents: 64,
          physicalWalls: 16,
          sourceVertices: 1681,
          sourceTriangles: 3200,
          all64GuestTerminalStatus: mode,
          allStopped: true,
          nullTaskError: true,
          sessionUsable: true,
          sdkPlayerTransformsMatching: true,
          scope:
            'Reachability negative only; not original all64 crossing arrival or performance qualification',
        };
      } finally {
        await session.close();
        assert.equal(session.transportResidency.childProcesses, 0);
        assert.equal(session.transportResidency.queuedRequests, 0);
      }
    },
  })),
  [
    'scripts/engine/check-r14-navigation-states.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-NAVIGATION-SCENARIOS.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
