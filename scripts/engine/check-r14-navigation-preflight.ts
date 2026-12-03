import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';

mkdirSync('artifacts/engine-functional/r14-navigation-preflight', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-navigation-preflight/run-'),
);
const runtime = resolve('target/release/game-runtime.exe'),
  player = resolve('target/release/ai-game-player.exe'),
  files: string[] = [];
const collisionDiagnostic = process.argv.includes(
  '--non-colliding-actor-diagnostic',
);
const extendedDiagnostic =
  collisionDiagnostic || process.argv.includes('--extended-cross-diagnostic');
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
await runEngineGate(
  'R14',
  'r14-navigation-scenarios/1',
  collisionDiagnostic
    ? 'navigation-collision-diagnostic'
    : extendedDiagnostic
      ? 'navigation-duration-diagnostic'
      : 'navigation-preflight',
  'BASELINE',
  (extendedDiagnostic ? ['cross'] : ['adjacent', 'cross']).map((mode) => ({
    id: 'actual-64-agent-' + mode + '-baseline',
    async run() {
      const fixture = createMotionFixture(output, 'navigation-' + mode),
        ticks = mode === 'cross' ? (extendedDiagnostic ? 3000 : 1200) : 720;
      const manifest = JSON.parse(
        readFileSync(join(fixture.root, fixture.manifests[1]!), 'utf8'),
      );
      manifest.physics.version = 'native-scene-physics/2';
      manifest.physics.layers.forEach((layer: { restitution: number }) => {
        layer.restitution = 0;
      });
      if (collisionDiagnostic) {
        manifest.physics.layers
          .find((layer: { name: string }) => layer.name === 'solid')
          .collidesWith.push('actors');
        manifest.physics.layers.push({
          name: 'actors',
          collidesWith: ['solid'],
          restitution: 0,
        });
        const path = join(fixture.root, fixture.scenes[1]!),
          scene = JSON.parse(readFileSync(path, 'utf8'));
        for (let i = 0; i < 96; i++)
          scene.objects[i].components.find(
            (c: { type: string }) => c.type === 'physics:collider3d',
          ).data.layer = 'actors';
        writeFileSync(path, JSON.stringify(scene));
      }
      writeFileSync(
        join(fixture.root, 'scripts/runtime.json'),
        JSON.stringify(manifest),
      );
      const sourcePath = join(fixture.root, 'scripts/motion-3d.ts');
      let code = readFileSync(sourcePath, 'utf8');
      if (mode === 'cross')
        code = code.replace(
          '[-16+3*(index%8)+1.5,.1,-16+3*Math.floor(index/8)]',
          '[12+(index%8),.1,-16+3*Math.floor(index/8)]',
        );
      code = code.replace(
        '  state.arrived=arrived;',
        `  const readNavigation=ctx.readNavigation;
    for(let index=0;index<64;index++){
      const body=('motion:body-'+String(index).padStart(3,'0')) as SemanticId;
      const x=Number(ctx.readField(body,'instance:t','/position/x')),y=Number(ctx.readField(body,'instance:t','/position/y')),z=Number(ctx.readField(body,'instance:t','/position/z'));
      if(![x,y,z].every(Number.isFinite))throw Error('nonfinite navigation body '+index);
      for(let wall=0;wall<16;wall++){
        const dx=Math.max(Math.abs(x-10)-.25,0),dz=Math.max(Math.abs(z-(-15+2*wall))-.25,0);
        if(dx*dx+dz*dz<.245*.245)throw Error('physical wall penetration '+JSON.stringify({index,wall,x,y,z}));
      }
    }
    if(ctx.tick===${ticks - 1} && arrived!==64)throw Error('64-agent ${mode} arrival failed '+JSON.stringify({arrived,agents:Array.from({length:64},(_,i)=>({id:i,state:readNavigation(('agent:'+i) as SemanticId),position:ctx.readField(('motion:body-'+String(i).padStart(3,'0')) as SemanticId,'instance:t','/position')}))}));
    state.arrived=arrived;`,
      );
      writeFileSync(sourcePath, code);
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
          sourcePath,
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 30000 },
      );
      // Use the project's installed SDK declaration, rather than treating emitted JS as type evidence.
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
      const packagePath = join(fixture.root, 'navigation-package.json');
      writeFileSync(
        packagePath,
        JSON.stringify(
          prepareNativePlayerPackage(
            fixture.root,
            { id: 'fixture:r14-navigation', name: 'Navigation', version: '1' },
            fixture.scenes[1]!,
            '0.4.0-preview.1',
          ).payload,
        ),
      );
      files.push(packagePath);
      const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: false,
          observeSdkAccess: true,
        }),
        trace = [];
      let failure: unknown = null,
        last;
      const captureNavigationSave = process.argv.includes(
        '--capture-navigation-save',
      );
      const store = captureNavigationSave
        ? new PlayerSaveStore(
            join(output, 'diagnostic-slots'),
            'fixture:r14-navigation-probe',
          )
        : undefined;
      try {
        for (let tick = 0; tick < ticks; tick += 8) {
          last = await session.advance(
            Array.from({ length: Math.min(8, ticks - tick) }, () => []),
          );
          // Long full-scale runs must not accumulate hundreds of expanded tick
          // replies in one JSON string. Preserve every raw batch addressably.
          const batchPath = raw(
            'sdk-batch-' + mode + '-' + String(tick).padStart(4, '0'),
            last,
          );
          trace.push({ tick, batchPath, failure: last.failure });
          if (store && [120, 1000, 2968].includes(tick) && !last.failure) {
            await session.savePersistent(store, 'slot-' + tick);
            raw('diagnostic-save-' + tick, store.read('slot-' + tick));
          }
          if (last.failure) {
            failure = last.failure;
            break;
          }
        }
        const observation = await session.observeNative(
          Array.from({ length: 256 }, (_, n) => ({
            object: motionBodyId(n),
            component: 'instance:t',
          })),
        );
        raw('sdk-' + mode, { last, failure, observation, trace });
        const request = raw('request-' + mode, { ticks, inputs: [] }),
          observationPath = join(output, 'player-' + mode + '.json');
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
            maxBuffer: 8 * 1024 * 1024,
          },
        );
        raw('player-process-' + mode, {
          exit: child.status,
          error: child.error?.message,
          stdout: child.stdout,
          stderr: child.stderr,
        });
        if (!failure) {
          assert.equal(child.status, 0, child.stdout + child.stderr);
          const observed = JSON.parse(readFileSync(observationPath, 'utf8'));
          files.push(observationPath);
          const transforms = observed.components.filter(
            ([key]: [{ component: string }]) => key.component === 'instance:t',
          );
          assert.deepEqual(
            transforms,
            observation.components.map((row) => [row.key, row.component]),
          );
        } else {
          assert.equal(
            child.error,
            undefined,
            'Player failure must not be a timeout or spawn error',
          );
          assert.notEqual(
            child.status,
            0,
            'Player must not hide an actual equivalent guest failure',
          );
          assert.match(child.stdout + child.stderr, /SDK_SYSTEM_FAILED/);
          assert.match(
            child.stdout + child.stderr,
            new RegExp('64-agent ' + mode + ' arrival failed'),
          );
        }
        return {
          mode,
          ticks,
          bodies: 256,
          characters: 32,
          agents: 64,
          physicalObstacles: 16,
          status: failure
            ? 'ATTRIBUTABLE_FULL_SCALE_FAILURE'
            : 'ACTUAL_FULL_SCALE_BASELINE_PASS',
          failure,
          installedSdkHash: hashFile(
            join(fixture.root, 'scripts/game-sdk.d.ts'),
          ),
          playerMatching: failure ? 'MATCHED_FAILURE' : true,
          qualification: 'NOT_RUN',
          extendedDiagnostic,
          collisionDiagnostic,
          collisionPolicy: collisionDiagnostic
            ? 'DIAGNOSTIC_ONLY96_KINEMATIC_ACTORS_DO_NOT_COLLIDE_MUTUALLY_WALLS_AND_ALL256_BODIES_RETAINED'
            : 'ORIGINAL_FROZEN_COLLISION_POLICY',
          original1200StepCaseAcceptance:
            'NOT_ESTABLISHED_BY_EXTENDED_DIAGNOSTIC',
        };
      } finally {
        await session.close();
        assert.equal(session.transportResidency.childProcesses, 0);
      }
    },
  })),
  [
    'scripts/engine/check-r14-navigation-preflight.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-NAVIGATION-SCENARIOS.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
