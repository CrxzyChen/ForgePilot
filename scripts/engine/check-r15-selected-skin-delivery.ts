import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createSelectedRenderAnimationFixture } from './selected-render-animation-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import contract from '../../docs/design/R15-SELECTED-SKIN-MESH-CONTRACT.json' with { type: 'json' };

mkdirSync('artifacts/engine-functional/r15-selected-skin-after', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-selected-skin-after/run-'),
  ),
  files: string[] = [contract.baseline];
const raw = (name: string, value: unknown) => {
  const p = join(output, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2) + '\n');
  files.push(p);
  return p;
};
const deps = buildSync({
  entryPoints: [
    'scripts/engine/selected-render-animation-fixture.ts',
    'studio/workspace/project-session-service.ts',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-selected-skin-after',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'selected-skin-delivery',
  'SELECTED_ACTUAL_WINDOW_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh512-static32-actors-four-parts-render1-and-basic-animation2-admission-SDK-save-independent-player-after',
      async run() {
        assert(contract.frozen);
        const before = JSON.parse(readFileSync(contract.baseline, 'utf8'));
        assert.equal(before.status, 'PASS');
        assert.equal(before.scope, 'BASELINE');
        for (const [path, hash] of Object.entries(before.artifactHashes))
          assert.equal(hashFile(path), hash);
        for (const [path, snapshot] of Object.entries(before.sourceSnapshots))
          assert.equal(
            hashFile(join(resolve(contract.baseline, '..'), String(snapshot))),
            before.hashes[path],
          );
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createSelectedRenderAnimationFixture(output);
        files.push(...fixture.files);
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        let restored: NativeProjectSession | undefined;
        try {
          for (let tick = 1; tick <= 4; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            const snapshot = session.renderSnapshot(1, tick)!;
            assert(snapshot);
            assert.equal(snapshot.payload.drawables.length, 640);
            assert.equal(snapshot.payload.lights!.length, 5);
            assert.equal(
              snapshot.payload.drawables.filter((d) => d.animation).length,
              128,
            );
            assert.equal(
              new Set(
                snapshot.payload.drawables
                  .filter((d) => d.animation)
                  .map((d) => (d.animation as any).state.instanceId),
              ).size,
              32,
            );
            raw('sdk-frame-' + tick, snapshot);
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
            }
            if (tick === 4) {
              assert.equal((await restored!.advance([[]])).failure, null);
              assert.deepEqual(
                await restored!.checkpoint(),
                await session.checkpoint(),
              );
              assert.deepEqual(
                restored!.renderSnapshot(1, 4)?.payload,
                snapshot.payload,
              );
            }
          }
          const request = raw('request', { ticks: 4, inputs: [] }),
            observation = join(output, 'player-observe.json');
          const run = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              fixture.packagePath,
              '--observe-runtime',
              observation,
              '--request',
              request,
            ],
            {
              windowsHide: true,
              encoding: 'utf8',
              timeout: 60000,
              maxBuffer: 16 * 1024 * 1024,
            },
          );
          raw('player-observe-process', {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stdout + run.stderr);
          const observed = JSON.parse(readFileSync(observation, 'utf8'));
          files.push(observation);
          assert.equal(observed.status, 'completed');
          assert.deepEqual(
            observed.renderSnapshot.payload,
            session.renderSnapshot(1, 4)!.payload,
          );
          return {
            staticMeshes: 512,
            actors: 32,
            materialPartitions: 4,
            drawables: 640,
            animatedDrawables: 128,
            bonesPerActor: 16,
            cornersPerActor: 1536,
            actualSdkTicks: 4,
            restoreTick: 3,
            matchingRestoredFutureTicks: 1,
            independentPlayerProcesses: 1,
            renderSelection: 'native-scene-render/1',
            animationSelection: 'native-scene-animation/2',
            targetController3: 'NOT_IMPLEMENTED_UNAVAILABLE',
            defaultLod: 'NOT_IMPLEMENTED',
            full600FrameQualification: 'NOT_RUN',
          };
        } finally {
          await restored?.close();
          await session.close();
        }
      },
    },
    {
      id: 'fresh-full-topology-ordinary-player-actual-window-after-hash-fix-LOD-and-performance-still-pending',
      run() {
        const fixture = createSelectedRenderAnimationFixture(
          join(output, 'window'),
        );
        files.push(...fixture.files);
        for (const resource of fixture.resources) {
          assert.equal(
            createHash('sha256')
              .update(readFileSync(join(fixture.root, resource.projectPath)))
              .digest('hex'),
            resource.sourceHash,
            'Fresh source mesh hash mismatch',
          );
        }
        const observations = [];
        for (const frames of [4, 5]) {
          const capture = join(output, 'player-full-' + frames + '.png');
          const run = spawnSync(
            resolve('target/debug/ai-game-player.exe'),
            [
              '--package',
              fixture.packagePath,
              '--smoke',
              String(frames),
              '--smoke-tick',
              '4',
              '--smoke-capture',
              capture,
            ],
            {
              windowsHide: true,
              encoding: 'utf8',
              timeout: 60000,
              maxBuffer: 24 * 1024 * 1024,
            },
          );
          raw('player-full-process-' + frames, {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stdout + run.stderr);
          assert(existsSync(capture));
          const report = JSON.parse(run.stdout);
          assert.equal(report.ok, true);
          assert.equal(report.framesPresented, frames);
          assert.equal(report.drawableCount, 640);
          assert.equal(report.capturedGpuFrame, true);
          files.push(capture);
          observations.push(report);
        }
        raw('actual-full-window-after', observations);
        return {
          actualWindowProcesses: 2,
          requestedSurfaceFrames: 9,
          actualSurfaceCaptures: 2,
          presentedFrameCount: 9,
          currentBindingPhysicalHash:
            'SOURCE_HASH_VALIDATED_WITH_DERIVED_PRECEDENCE',
          staticMeshes: 512,
          actors: 32,
          partsPerActor: 4,
          drawables: 640,
          defaultLod: 'NOT_IMPLEMENTED',
          animationSourceHotReads:
            'CODE_REVIEW_FRAME_READS_NOT_YET_INSTRUMENTED',
          studioFullViewport:
            'NOT_RUN_HARNESS_REQUIRES_ACTUAL_ANIMATION_AND_OBJ_PORTS',
          full120Warm600x3: 'NOT_RUN',
          formalAcceptance: 'NOT_THIS_BASELINE',
        };
      },
    },
    {
      id: 'ordinary-full-window-rejects-physical-GLB-mutation-with-original-declared-hash',
      run() {
        const fixture = createSelectedRenderAnimationFixture(
          join(output, 'corrupt'),
        );
        const model = fixture.resources.find((r) =>
          r.projectPath.endsWith('.glb'),
        )!;
        assert(model);
        const path = join(fixture.root, model.projectPath);
        const bytes = readFileSync(path);
        assert.equal(
          createHash('sha256').update(bytes).digest('hex'),
          model.sourceHash,
        );
        bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1;
        writeFileSync(path, bytes);
        files.push(...fixture.files);
        const capture = join(output, 'rejected-corrupt.png');
        const run = spawnSync(
          resolve('target/debug/ai-game-player.exe'),
          [
            '--package',
            fixture.packagePath,
            '--smoke',
            '1',
            '--smoke-tick',
            '4',
            '--smoke-capture',
            capture,
          ],
          {
            windowsHide: true,
            encoding: 'utf8',
            timeout: 60000,
            maxBuffer: 24 * 1024 * 1024,
          },
        );
        raw('physical-mutation-process', {
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert(!run.error);
        assert.equal(run.status, 1, run.stdout + run.stderr);
        assert.match(
          run.stderr,
          /Published animation mesh changed; refresh runtime snapshot/u,
        );
        assert.equal(existsSync(capture), false);
        return {
          actualWindowProcesses: 1,
          physicalMutationRejected: true,
          successfulGpuCaptures: 0,
          declaredHashFallback: false,
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-selected-skin-delivery.ts',
    'docs/design/R15-SELECTED-SKIN-MESH-CONTRACT.json',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
