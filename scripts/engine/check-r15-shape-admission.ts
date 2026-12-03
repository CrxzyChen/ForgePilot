import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createMixedShapeProject } from './mixed-shape-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NATIVE_SHAPE2D_DESCRIPTOR } from '../../studio/contracts/native-shape2d-descriptor.ts';
import contract from '../../docs/design/R15-SHAPE-SOURCE-CONTRACT.json' with { type: 'json' };
import amendment from '../../docs/design/R15-SHAPE-RGBA-AMENDMENT.json' with { type: 'json' };
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-shape-admission', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-shape-admission/run-'),
);
const files: string[] = [];
const deps = buildSync({
  entryPoints: [
    'studio/workspace/project-session-service.ts',
    'studio/workspace/player-build-service.ts',
    'scripts/engine/mixed-shape-project-fixture.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-shape-admission',
  metafile: true,
  logLevel: 'silent',
});
const raw = (name: string, value: unknown) => {
  const p = join(output, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
  files.push(p);
  return p;
};
function player(pkg: unknown, ticks: number, name: string) {
  const path = raw(name + '-package', pkg),
    request = raw(name + '-request', { ticks, inputs: [] }),
    observation = join(output, name + '-observation.json');
  const run = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    ['--package', path, '--observe-runtime', observation, '--request', request],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  raw(name + '-process', {
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  assert(!run.error);
  if (run.status !== 0)
    return { exit: run.status, error: run.stdout + run.stderr };
  files.push(observation);
  return JSON.parse(readFileSync(observation, 'utf8'));
}
const pack = (fixture: ReturnType<typeof createMixedShapeProject>) =>
  prepareNativePlayerPackage(
    fixture.root,
    { id: 'fixture:r15-shape', name: 'Shape', version: '1' },
    fixture.manifest.scene,
    '0.4.0-preview.1',
  ).payload;
const shape = (scene: ReturnType<typeof createMixedShapeProject>['scene']) =>
  scene.objects
    .find((o) => o.id === 'fixture:sprite-0')!
    .components.find((c) => c.type === 'render:shape2d')!;

await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'shape-admission',
  'SELECTED_RECTANGLE_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'selected-engine-schema-source-negatives-including-dormant-unknown-shapes',
      run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        assert(contract.frozen);
        assert.deepEqual(
          Object.fromEntries(
            NATIVE_SHAPE2D_DESCRIPTOR.fields.map(({ name, ...value }) => [
              name,
              value,
            ]),
          ),
          { ...contract.fields, ...amendment.descriptorOverride },
        );
        const fixture = createMixedShapeProject(output, 'source-negatives');
        files.push(...fixture.files);
        const initial = structuredClone(fixture.scene);
        const mutations = [
          { shape: 'circle' },
          { shape: 'capsule' },
          { shape: '' },
          { shape: 0 },
          { size: { x: 0, y: 1 } },
          { size: { x: 1e40, y: 1 } },
          { size: { x: 1, y: 1, z: 1 } },
          { layer: 1000001 },
          { color: 'white' },
          { extra: 1 },
        ];
        for (const mutation of mutations) {
          const bad = structuredClone(initial);
          Object.assign(shape(bad).data, mutation);
          fixture.put(fixture.manifest.scene, bad);
          assert.throws(() => prepareNativeProjectDefinition(fixture.root));
        }
        const missing = structuredClone(initial);
        delete shape(missing).data.shape;
        fixture.put(fixture.manifest.scene, missing);
        assert.throws(() => prepareNativeProjectDefinition(fixture.root));
        const dormant = structuredClone(initial);
        shape(dormant).enabled = false;
        shape(dormant).data.shape = 'circle';
        fixture.put(fixture.manifest.scene, dormant);
        assert.throws(() => prepareNativeProjectDefinition(fixture.root));
        fixture.put(fixture.manifest.scene, initial);
        pack(fixture);
        return {
          sourceNegatives: mutations.length + 2,
          validSelectedMixed: 'ADMITTED',
          fullPerformance: 'NOT_RUN',
        };
      },
    },
    {
      id: 'ordinary-SDK-caught-invalid-values-and-batch-are-atomic-with-save-and-independent-player',
      async run() {
        const fixture = createMixedShapeProject(output, 'caught-sdk');
        files.push(...fixture.files);
        fixture.put(
          'scripts/light.ts',
          `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
      if(ctx.tick===0)ctx.writeField('fixture:sprite-0','instance:shape2d','/color','#12345680');
      const invalid=[['/shape','circle','SDK_SCHEMA_INVALID'],['/shape','capsule','SDK_SCHEMA_INVALID'],['/size',{x:0,y:1},'SDK_SCHEMA_INVALID'],['/size',{x:1e40,y:1},'SDK_NUMBER_INVALID'],['/layer',1000001,'SDK_SCHEMA_INVALID'],['/color','white','SDK_SCHEMA_INVALID']];
      for(const [path,value,expected]of invalid){try{ctx.writeField('fixture:sprite-0','instance:shape2d',path,value);}catch(e){if((e as {code:string}).code===expected)continue;throw e;}throw Error('shape rule bypass');}
      try{ctx.writeBatch([{object:'fixture:sprite-0',component:'instance:shape2d',pointer:'/color',value:'#ff0000'},{object:'fixture:sprite-0',component:'instance:shape2d',pointer:'/shape',value:'capsule'}]);}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({rejectedPerTick:7});return;}throw e;}throw Error('batch bypass');
    }});`,
        );
        const pkg = pack(fixture),
          session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
        let restored: NativeProjectSession | undefined;
        try {
          assert.equal((await session.advance([[]])).failure, null);
          const saved = await session.checkpoint(),
            first = session.renderSnapshot(1, 1)!;
          const drawable = first.payload.drawables.find(
            (d) => d.objectId === 'fixture:sprite-0',
          )!;
          assert.deepEqual(
            drawable.tint,
            [0.070588235294, 0.203921568627, 0.337254901961, 0.501960784314],
          );
          assert(!JSON.stringify(saved).includes('capsule'));
          assert(!JSON.stringify(saved).includes('circle'));
          raw('caught-sdk-first', { saved, first });
          restored = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
          await restored.restore(saved);
          assert.deepEqual(
            restored.renderSnapshot(1, 0)?.payload,
            first.payload,
          );
          for (let i = 0; i < 4; i++) {
            assert.equal((await session.advance([[]])).failure, null);
            assert.equal((await restored.advance([[]])).failure, null);
            assert.deepEqual(
              await restored.checkpoint(),
              await session.checkpoint(),
            );
            assert.deepEqual(
              restored.renderSnapshot(1, i + 1)?.payload,
              session.renderSnapshot(1, i + 2)?.payload,
            );
            assert.equal(
              session.renderSnapshot(1, i + 2)!.payload.drawables,
              first.payload.drawables,
            );
          }
          const observed = player(pkg, 5, 'caught-sdk');
          assert.equal(observed.status, 'completed', JSON.stringify(observed));
          assert.deepEqual(
            observed.renderSnapshot.payload,
            session.renderSnapshot(1, 5)!.payload,
          );
          raw('caught-sdk-final', {
            observed,
            saved: await session.checkpoint(),
          });
          return {
            actualSdkTicks: 5,
            invalidWritesCaught: 30,
            atomicBatchesRejected: 5,
            matchingRestoreFutureTicks: 4,
            independentPlayerProcesses: 1,
            staticDrawables: 'SAME_IDENTITY',
            componentPublication: 'NO_INVALID_VALUES',
            solverOrExternalIoRollback: 'NOT_CLAIMED',
          };
        } finally {
          await restored?.close();
          await session.close();
        }
      },
    },
    {
      id: 'independent-player-rejects-missing-expanded-or-weakened-selected-shape-rules',
      run() {
        const fixture = createMixedShapeProject(output, 'forged');
        files.push(...fixture.files);
        const pkg = pack(fixture);
        for (const [name, constraints] of [
          ['missing', undefined],
          ['expanded', { enum: ['rectangle', 'circle'] }],
          ['empty', { enum: [] }],
        ] as const) {
          const bad = structuredClone(pkg) as any;
          const field = bad.runtime.native.program.registry.components
            .find((d: { type: string }) => d.type === 'render:shape2d')
            .fields.find((f: { name: string }) => f.name === 'shape');
          if (constraints === undefined) delete field.constraints;
          else field.constraints = constraints;
          const rejected = player(bad, 1, 'forged-' + name);
          assert.equal(rejected.exit, 1, JSON.stringify(rejected));
          assert.match(rejected.error, /shape schema/u);
        }
        return {
          independentForgedPackagesRejected: 3,
          expandedEnum: 'UNAVAILABLE_NOT_FAKE_GEOMETRY',
        };
      },
    },
    {
      id: 'uncaught-invalid-SDK-shape-preserves-failed-session-and-restores-without-silent-continuation',
      async run() {
        const fixture = createMixedShapeProject(output, 'terminal');
        files.push(...fixture.files);
        fixture.put(
          'scripts/light.ts',
          `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:sprite-0','instance:shape2d','/shape','circle');}});`,
        );
        const pkg = pack(fixture),
          session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
        try {
          const saved = await session.checkpoint(),
            result = await session.advance([[]]);
          assert(result.failure);
          assert.equal(result.next_tick, 0);
          await assert.rejects(session.advance([[]]), /failed session/u);
          await session.restore(saved);
          const repeated = await session.advance([[]]);
          assert(repeated.failure);
          assert.equal(repeated.next_tick, 0);
          raw('terminal-sdk', { saved, result, repeated });
        } finally {
          await session.close();
        }
        const observed = player(pkg, 1, 'terminal-sdk');
        assert.notEqual(observed.status, 'completed');
        raw('terminal-player-result', observed);
        return {
          failedTick: 0,
          continuation: 'REJECTED_UNTIL_RESTORE',
          restoredFailure: 'REPRODUCIBLE',
          solverOrExternalIoRollback: 'NOT_CLAIMED',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-shape-admission.ts',
    'docs/design/R15-SHAPE-SOURCE-CONTRACT.json',
    'docs/design/R15-SHAPE-RGBA-AMENDMENT.json',
    'schemas/native-shape2d-component.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
