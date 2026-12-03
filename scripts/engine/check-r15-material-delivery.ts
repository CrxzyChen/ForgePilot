import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createMaterialProject } from './material-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
mkdirSync('artifacts/engine-functional/r15-material-delivery', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-material-delivery/run-'),
  ),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const p = join(output, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
  files.push(p);
  return p;
}
function player(pkg: unknown, ticks: number, name: string) {
  const observation = join(output, name + '-observation.json');
  const run = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    [
      '--package',
      raw(name + '-package', pkg),
      '--observe-runtime',
      observation,
      '--request',
      raw(name + '-request', { ticks, inputs: [] }),
    ],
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
function packageSource(fixture: ReturnType<typeof createMaterialProject>) {
  return prepareNativePlayerPackage(
    fixture.root,
    { id: 'fixture:material-package', name: 'Source material', version: '1' },
    fixture.manifest.scene,
    '0.4.0-preview.1',
  ).payload;
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'material-delivery',
  'SELECTED_MATERIAL_SCALARS_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'actual-ten-field-source-sdk-save-new-process-independent-player-and-unchanged-parts',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createMaterialProject(output);
        files.push(...fixture.files);
        const pkg = packageSource(fixture),
          session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
        let restored: NativeProjectSession | undefined;
        const rows: Array<{
          tick: number;
          snapshot: RuntimeRenderSnapshot;
          observed: unknown;
        }> = [];
        try {
          const initial = session.renderSnapshot(1, 0)!;
          const root = initial.payload.drawables.find(
            (d) => d.objectId === 'fixture:root',
          );
          assert(root);
          for (let tick = 1; tick <= 12; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            const snapshot = session.renderSnapshot(1, tick)!;
            assert.equal(
              snapshot.payload.drawables.find(
                (d) => d.objectId === 'fixture:root',
              ),
              root,
            );
            const observed = player(pkg, tick, 'tick-' + tick);
            assert.equal(
              observed.status,
              'completed',
              JSON.stringify(observed),
            );
            assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
            rows.push({ tick, snapshot, observed });
            if (tick === 3) {
              restored = await NativeProjectSession.open(
                fixture.root,
                resolve('target/debug/game-runtime.exe'),
                { render: true },
              );
              await restored.restore(await session.checkpoint());
              assert.deepEqual(
                restored.renderSnapshot(1, 0)?.payload,
                snapshot.payload,
              );
            } else if (tick > 3 && restored) {
              assert.equal((await restored.advance([[]])).failure, null);
              assert.deepEqual(
                restored.renderSnapshot(1, tick)?.payload,
                snapshot.payload,
              );
              assert.deepEqual(
                await restored.checkpoint(),
                await session.checkpoint(),
              );
            }
          }
          const binding = (index: number) =>
            rows[index]!.snapshot.payload.drawables.find(
              (d) => d.objectId === 'fixture:mesh',
            )!.materialBinding;
          assert.equal(binding(1)?.mode, 'toon');
          assert.equal(binding(2)?.metallic, 0.9);
          assert.equal(binding(3)?.roughness, 0.9);
          assert.equal(
            binding(5)?.metallic,
            0,
            'Rejected SDK write mutated the material',
          );
          assert.equal(binding(7), undefined);
          assert.equal(binding(8)?.doubleSided, true);
          assert.equal(
            rows[10]!.snapshot.payload.drawables,
            rows[11]!.snapshot.payload.drawables,
            'Unchanged Tick rebuilt the material display list',
          );
          assert.match(
            JSON.stringify(await session.checkpoint()),
            /metalRejected.*true/,
          );
          raw('actual-rows', rows);
          assert.match(
            JSON.stringify(await session.checkpoint()),
            /resourceRejected.*true/,
          );
          return {
            sourceObjects: 8,
            actualSdkTicks: 12,
            independentPlayerProcesses: 12,
            restoreTick: 3,
            matchingFutureTicks: 9,
            sourceFields: 10,
            unchangedRootDrawable: 'REUSED',
            textureDataChannels: 'NOT_REQUESTED_BY_THIS_TWO_CUBE_SCALAR_FIXTURE',
            fullQualification: 'NOT_RUN',
          };
        } finally {
          await restored?.close();
          await session.close();
        }
      },
    },
    {
      id: 'source-malformed-unknown-missing-range-enum-color-mask-and-undeclared-images-reject',
      run() {
        const invalids: [string, unknown][] = [
          ['mode', 'fallback'],
          ['alpha', 'blend'],
          ['metallic', 2],
          ['roughness', -1],
          ['cutoff', 1e300],
          ['doubleSided', 1],
          ['color', '#ffffff80'],
          ['texture', 'image:undeclared'],
          ['normalTexture', 'image:undeclared'],
          ['alpha', 'mask'],
        ];
        const rows = [];
        for (const [index, [field, value]] of invalids.entries()) {
          const fixture = createMaterialProject(output, 'negative-' + index);
          const component = fixture.scene.objects
            .find((o) => o.id === 'fixture:mesh')!
            .components.find((c) => c.type === 'render:material')!;
          component.data[field] = value;
          fixture.put(fixture.manifest.scene, fixture.scene);
          files.push(...fixture.files);
          let rejection = '',
            code = '';
          try {
            prepareNativeProjectDefinition(fixture.root);
          } catch (e) {
            rejection = String(e);
            code = (e as { code: string }).code;
          }
          assert.match(code, /NATIVE_RENDER_/);
          rows.push({ field, value, rejection, code });
        }
        for (const mode of ['missing', 'unknown']) {
          const fixture = createMaterialProject(output, mode);
          const component = fixture.scene.objects
            .find((o) => o.id === 'fixture:mesh')!
            .components.find((c) => c.type === 'render:material')!;
          if (mode === 'missing') delete component.data.mode;
          else component.data.driver = 'device-pointer';
          fixture.put(fixture.manifest.scene, fixture.scene);
          files.push(...fixture.files);
          assert.throws(
            () => prepareNativeProjectDefinition(fixture.root),
            /exactly ten/,
          );
        }
        raw('source-negatives', rows);
        return {
          negativeSourceProjects: 12,
          ordinaryCompiler: 'STRICT',
          fallback: 'NONE',
        };
      },
    },
    {
      id: 'independent-player-weakened-material-descriptor-and-bad-data-reject',
      run() {
        const fixture = createMaterialProject(output, 'player-negatives'),
          pkg = packageSource(fixture);
        files.push(...fixture.files);
        const weak = structuredClone(pkg) as any;
        const descriptor = weak.runtime.native.program.registry.components.find(
          (c: any) => c.type === 'render:material',
        );
        descriptor.fields.find(
          (f: any) => f.name === 'metallic',
        ).constraints.maximum = 2;
        const rejected = player(weak, 1, 'weak-descriptor');
        assert.match(rejected.error, /NATIVE_RENDER_REGISTRY_INVALID/);
        const bad = structuredClone(pkg) as any;
        const component = bad.runtime.native.program.components.find(
          (entry: any) => entry[1].component_type === 'render:material',
        );
        component[1].value.mode = 'unknown';
        const outcome = player(bad, 1, 'bad-data');
        assert(outcome.exit !== 0 || outcome.status === 'failed');
        raw('player-negatives', { rejected, outcome });
        return {
          weakenedDescriptor: 'REJECTED',
          badSourceData: 'REJECTED',
          publicSdkOperationsAdded: 0,
        };
      },
    },
    {
      id: 'sdk-valid-mask-on-non-uv-cube-fails-post-commit-with-terminal-host-and-independent-player',
      async run() {
        const fixture = createMaterialProject(output, 'terminal-mask');
        fixture.put(
          'scripts/light.ts',
          `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.writeField('fixture:mesh','instance:material','/alpha','mask');}});`,
        );
        files.push(...fixture.files);
        const pkg = packageSource(fixture),
          session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
        try {
          assert(session.renderSnapshot(1, 0));
          await assert.rejects(
            session.advance([[]]),
            /Mask delivery|MASK_UNAVAILABLE/,
          );
          assert.equal(session.renderSnapshot(1, 1), undefined);
          await assert.rejects(session.advance([[]]), /failed session/);
          assert.equal(session.transportResidency.childProcesses, 0);
          const observed = player(pkg, 1, 'terminal-mask');
          assert.match(observed.error, /MASK_UNAVAILABLE/);
          raw('actual-terminal', {
            diagnostic: session.renderDiagnostic,
            residency: session.transportResidency,
            observed,
          });
          return {
            sdkWrite: 'ADMITTED_BEFORE_DERIVED_RENDER_REJECTION',
            worldTickMayHaveCommitted: true,
            staleFrame: 'UNAVAILABLE',
            continuation: 'REJECTED',
            childProcesses: 0,
            solverOrIoRollback: 'NOT_CLAIMED',
          };
        } finally {
          await session.close();
        }
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-material-delivery.ts',
    'scripts/engine/material-project-fixture.ts',
    'scripts/engine/directional-project-fixture.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'docs/design/R15-MATERIAL-SOURCE-CONTRACT.json',
    'docs/design/R15-MATERIAL-PROJECTION-CONTRACT.json',
    'schemas/native-material-component.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
