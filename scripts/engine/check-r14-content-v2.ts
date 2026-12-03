import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/native-scene-physics-v2.schema.json' with { type: 'json' };
import contract from '../../docs/design/R14-PHYSICS-CONTENT-V2.json' with { type: 'json' };
import { nativeScenePhysics } from '../../studio/compiler/native-scene-physics.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { describeRuntimeSdk } from '../../studio/capabilities/game-sdk-description.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { requireRustCases } from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r14-content-v2', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-content-v2/run-'),
);
const runtime = resolve('target/debug/game-runtime.exe');
const player = resolve('target/debug/ai-game-player.exe');
const files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return value;
};
const fixtures = [0, 1].map((index) => {
  const fixture = createMotionFixture(output, 'content-v2-' + index);
  const manifest = JSON.parse(
    readFileSync(join(fixture.root, fixture.manifests[index]!), 'utf8'),
  );
  manifest.physics.version = contract.selection;
  manifest.physics.layers.forEach((layer: { restitution: number }) => {
    layer.restitution = index === 0 ? 0.8 : 0;
  });
  // The primary package consumes the same admitted world as this host run.
  writeFileSync(
    join(fixture.root, 'scripts/runtime.json'),
    JSON.stringify(manifest),
  );
  const scene = JSON.parse(
    readFileSync(join(fixture.root, fixture.scenes[index]!), 'utf8'),
  );
  const dim = index ? '3d' : '2d';
  const vector = (x: number, y: number, z = 0) =>
    index ? { x, y, z } : { x, y };
  for (const [bodyIndex, position, size] of [
    [113, vector(0, 2), vector(0.5, 0.5, 0.5)],
    [111, vector(0, 1), vector(4, 0.3, 4)],
  ] as const) {
    const body = scene.objects[bodyIndex];
    body.components.find(
      (c: { type: string }) => c.type === 'core:transform' + dim,
    ).data.position = position;
    const collider = body.components.find(
      (c: { type: string }) => c.type === 'physics:collider' + dim,
    );
    collider.data.size = size;
    collider.data.shape =
      bodyIndex === 113 ? (index ? 'sphere' : 'circle') : 'box';
    if (bodyIndex === 111) {
      collider.data.isTrigger = true;
      collider.data.layer = 'trigger';
    }
  }
  writeFileSync(
    join(fixture.root, fixture.scenes[index]!),
    JSON.stringify(scene),
  );
  const script = join(fixture.root, `scripts/motion-${dim}.ts`);
  let code = readFileSync(script, 'utf8');
  code = code.replace(
    /type State=\{[^\n]+\};/,
    'type State={contacts?:number;updates?:number;lastContact?:Json;arrived?:number;snapshotTick?:number;enter?:number;stay?:number;exit?:number;sensorExit?:number;lastY?:number;rose?:boolean};',
  );
  code = code.replace(
    / onEvent\(event,ctx\)\{[^\n]+\},/,
    ` onEvent(event,ctx){if(event.type==='core:physics-contact'||event.type==='core:physics-contact-stay'){const pair=event.payload as {a:string;b:string;sensor:boolean;started?:boolean};if(pair.a==='motion:body-113'||pair.b==='motion:body-113'){const state=(ctx.getState()||{}) as State;if(event.type==='core:physics-contact-stay')state.stay=(state.stay||0)+1;else if(pair.started)state.enter=(state.enter||0)+1;else {state.exit=(state.exit||0)+1;if(pair.sensor)state.sensorExit=(state.sensorExit||0)+1;}ctx.setState(state);}}},`,
  );
  code = code.replace(
    '  const state=(ctx.getState()||{}) as State;',
    `  const state=(ctx.getState()||{}) as State;
  const y=ctx.readField('motion:body-113','instance:t','/position/y') as number;
  if(state.lastY!==undefined&&state.lastY<1&&y>state.lastY+.005)state.rose=true;state.lastY=y;
  if(ctx.tick===119&&(!(state.enter!>0)||!(state.stay!>0)||!(state.sensorExit!>0)${index === 0 ? '||!state.rose' : ''}))throw Error('missing actual contact lifecycle or bounce');`,
  );
  writeFileSync(script, code);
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
      script,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  raw(`typed-${index}`, {
    exit: typed.status,
    stdout: typed.stdout,
    stderr: typed.stderr,
  });
  assert.equal(typed.status, 0, typed.stdout + typed.stderr);
  const definition = prepareNativeProjectDefinition(fixture.root);
  assert.equal(definition.command.physics?.version, contract.compiledSource);
  assert.equal(definition.command.physics?.world.bodies.length, 256);
  const prepared = prepareNativePlayerPackage(
    fixture.root,
    { id: 'fixture:r14-content', name: 'Physics Content', version: '1' },
    fixture.scenes[index]!,
    '0.4.0-preview.1',
  );
  const packagePath = join(fixture.root, 'player-package.json');
  writeFileSync(packagePath, JSON.stringify(prepared.payload));
  files.push(...fixture.files);
  return {
    ...fixture,
    manifest,
    definition,
    packagePath,
    script,
    sceneIndex: index,
  };
});

await runEngineGate(
  'R14',
  contract.identity,
  'content-v2',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'selection-schema-discovery-and-negatives',
      run() {
        const validate = new Ajv2020({ strict: false }).compile(schema);
        for (const fixture of fixtures) {
          assert(validate(fixture.manifest.physics));
          const selected = nativeScenePhysics(
            fixture.manifest.physics,
            fixture.manifest.version,
          )!;
          assert.equal(selected.version, contract.selection);
          for (const invalid of [
            undefined,
            -0.01,
            1.01,
            NaN,
            Infinity,
            '0.5',
          ]) {
            const source = structuredClone(fixture.manifest.physics);
            source.layers[0].restitution = invalid;
            assert.throws(() =>
              nativeScenePhysics(source, fixture.manifest.version),
            );
            if (typeof invalid !== 'number' || Number.isFinite(invalid))
              assert(!validate(source));
          }
          assert.throws(() =>
            nativeScenePhysics(
              {
                ...fixture.manifest.physics,
                version: 'native-scene-physics/unknown',
              },
              fixture.manifest.version,
            ),
          );
          const old = structuredClone(fixture.manifest.physics);
          old.version = 'native-scene-physics/1';
          assert.throws(() =>
            nativeScenePhysics(old, fixture.manifest.version),
          );
          old.layers.forEach(
            (layer: { restitution?: number }) => delete layer.restitution,
          );
          assert.equal(
            nativeScenePhysics(old, fixture.manifest.version)!.version,
            'native-scene-physics/1',
          );
          const description = describeRuntimeSdk(fixture.root);
          for (const name of [
            'ctx.queryPhysicsSnapshot',
            'ctx.commandPhysics',
            ...(fixture.sceneIndex ? ['ctx.moveCharacter'] : []),
          ]) {
            const op = description.operations.find((op) => op.name === name)!;
            assert.equal(op.state, 'available');
            assert.equal(op.requiredCapability, contract.selection);
          }
          assert.equal(description.qualification, 'NOT_EVALUATED');
        }
        return raw('selection', {
          dimensions: 2,
          bodiesEach: 256,
          invalidCoefficientsEach: 6,
          discovery: 'SELECTED_UNQUALIFIED',
          sdk: contract.sdk,
        });
      },
    },
    {
      id: 'resident-contacts-negative-and-restore-unit-cases',
      run() {
        return raw(
          'rust-cases',
          requireRustCases([
            'resident_active_contacts_2d_restore_sleep_separation_and_removal',
            'resident_active_contacts_3d_restore_sleep_separation_and_removal',
            'resident_active_contact_collection_rejects_overflow_without_truncation',
            'selected_contact_stay_order_guest_delivery_restore_and_mode_rejection',
            'selected_contact_stay_shared_event_overflow_quarantines_without_truncation',
          ]),
        );
      },
    },
    {
      id: 'ordinary-sdk-player-and-full-solver-continuation',
      async run() {
        const rows = [];
        for (const fixture of fixtures) {
          const store = new PlayerSaveStore(
            join(output, 'slots-' + fixture.sceneIndex),
            'fixture:r14-content',
          );
          const sessions: NativeProjectSession[] = [];
          const samples = [];
          try {
            const open = async () => {
              const session = await NativeProjectSession.open(
                fixture.root,
                runtime,
                { observe: false, render: false, observeSdkAccess: true },
              );
              sessions.push(session);
              return session;
            };
            const host = await open();
            for (let tick = 0; tick < 120; tick += 8) {
              const receipt = await host.advance(
                Array.from({ length: 8 }, () => []),
              );
              samples.push(receipt);
              assert.equal(
                receipt.failure,
                null,
                JSON.stringify(receipt.failure),
              );
            }
            const work = samples.at(-1)!.backend_work!.physics!;
            assert.equal(work.steps, 120);
            assert.equal(work.configured_insertions, 256);
            assert.equal(
              work.cold_checkpoint_captures,
              samples[0]!.backend_work!.physics!.cold_checkpoint_captures,
            );
            assert.equal(samples.at(-1)!.world_work!.full_world_snapshots, 0);
            const keys = Array.from({ length: 256 }, (_, i) => ({
              object: motionBodyId(i),
              component: 'instance:t',
            }));
            const observed = await host.observeNative(keys);
            await host.savePersistent(store, 'slot-0');
            const encoded = store.read('slot-0');
            const resumed = await open();
            assert.equal(
              (await resumed.loadPersistent(store, 'slot-0')).status,
              'loaded',
            );
            await resumed.savePersistent(store, 'slot-1');
            assert.deepEqual(store.read('slot-1'), encoded);
            for (let tick = 120; tick < 152; tick += 8) {
              const frames = Array.from({ length: 8 }, () => []);
              assert.equal((await host.advance(frames)).failure, null);
              assert.equal((await resumed.advance(frames)).failure, null);
            }
            await host.savePersistent(store, 'slot-2');
            await resumed.savePersistent(store, 'slot-3');
            assert.deepEqual(store.read('slot-3'), store.read('slot-2'));
            const requestPath = join(
              output,
              'player-request-' + fixture.sceneIndex + '.json',
            );
            const observationPath = join(
              output,
              'player-observation-' + fixture.sceneIndex + '.json',
            );
            writeFileSync(
              requestPath,
              JSON.stringify({ ticks: 120, inputs: [] }),
            );
            files.push(requestPath, observationPath);
            const child = spawnSync(
              player,
              [
                '--package',
                fixture.packagePath,
                '--observe-runtime',
                observationPath,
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
            raw('player-run-' + fixture.sceneIndex, {
              exit: child.status,
              error: child.error?.message,
              stdout: child.stdout,
              stderr: child.stderr,
            });
            assert.equal(child.status, 0, child.stdout + child.stderr);
            const playerState = JSON.parse(
              readFileSync(observationPath, 'utf8'),
            );
            assert.equal(playerState.tick, 120);
            const transforms = playerState.components.filter(
              ([key]: [{ component: string }]) =>
                key.component === 'instance:t',
            );
            assert.deepEqual(
              transforms,
              observed.components.map((row) => [row.key, row.component]),
            );
            rows.push({
              dimension: fixture.sceneIndex ? '3d' : '2d',
              actualGuestAssertions:
                'contact enter/stay/sensor exit; 2D rebound',
              bodyCount: 256,
              hostPlayerTransformsEqual: true,
              fullSaveEqual: true,
              continuationTicks: 32,
              work,
              performance: 'NOT_QUALIFIED',
            });
          } finally {
            for (const session of sessions) {
              await session.close();
              assert.equal(session.transportResidency.childProcesses, 0);
            }
            raw('runtime-samples-' + fixture.sceneIndex, samples);
          }
        }
        return raw('ordinary-paths', {
          rows,
          scope:
            'Debug behavior and source-selected content only; not P79 acceptance, 600-Tick Release, window/input, all character variants or navigation qualification.',
        });
      },
    },
  ],
  [
    'scripts/engine/check-r14-content-v2.ts',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'studio/compiler/native-scene-physics.ts',
    'studio/capabilities/game-sdk-description.ts',
    'schemas/native-scene-physics-v2.schema.json',
    'schemas/game-sdk-description.schema.json',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
