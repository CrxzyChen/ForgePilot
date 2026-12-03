import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createSelectedRenderAnimationFixture } from './selected-render-animation-fixture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import contract from '../../docs/design/R15-ANIMATION-FRAME-BYTES-CONTRACT.json' with { type: 'json' };

mkdirSync('artifacts/engine-functional/r15-animation-read-after', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-animation-read-after/run-'),
);
const files: string[] = [contract.baseline];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
};
const deps = buildSync({
  entryPoints: ['scripts/engine/selected-render-animation-fixture.ts'],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-animation-read-after',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'animation-read-delivery',
  'SELECTED_ACTUAL_WINDOW_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'actual512static32actor-four-part-unchanged-window-frame-read-and-shared-byte-work-after',
      run() {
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
        const rows: any[] = [];
        for (const frames of [4, 5]) {
          const capture = join(output, 'player-' + frames + '.png');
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
              maxBuffer: 32 * 1024 * 1024,
              env: { ...process.env, AIGAME_ANIMATION_PROFILE: '1' },
            },
          );
          raw('process-' + frames, {
            exit: run.status,
            error: run.error?.message,
            stdout: run.stdout,
            stderr: run.stderr,
          });
          assert(!run.error);
          assert.equal(run.status, 0, run.stderr);
          const report = JSON.parse(run.stdout);
          assert.equal(report.ok, true);
          assert.equal(report.framesPresented, frames);
          assert.equal(report.drawableCount, 640);
          assert.equal(report.capturedGpuFrame, true);
          files.push(capture);
          const original = Object.keys(before.artifactHashes).find((p) =>
            p.endsWith('player-' + frames + '.png'),
          )!;
          assert(original);
          assert.deepEqual(
            readRgbaCapture(capture).pixels,
            readRgbaCapture(original).pixels,
            'Shared animation bytes changed pixels',
          );
          rows.push(report);
          const stages: Record<
            string,
            { samples: number; totalMs: number; maxMs: number }
          > = {};
          for (const match of run.stderr.matchAll(
            /animation-profile ([a-z-]+) ([0-9.]+)/gu,
          )) {
            const value = Number(match[2]),
              stage = (stages[match[1]!] ??= {
                samples: 0,
                totalMs: 0,
                maxMs: 0,
              });
            stage.samples++;
            stage.totalMs += value;
            stage.maxMs = Math.max(stage.maxMs, value);
          }
          assert(stages['source-read-parse']!.samples >= 128 * frames);
          raw('profile-stages-' + frames, stages);
        }
        const a = rows[0].staticMeshResources.animationReadWork,
          b = rows[1].staticMeshResources.animationReadWork;
        const delta = Object.fromEntries(
          Object.keys(a).map((k) => [k, b[k] - a[k]]),
        );
        assert.equal(delta.physicalReads, 10);
        assert.equal(delta.physicalBytes, 1333352);
        assert.equal(delta.frameCacheCopyBytes, 666676);
        raw('actual-window-after', rows);
        raw('unchanged-extra-frame-work', delta);
        return {
          staticMeshes: 512,
          actors: 32,
          partsPerActor: 4,
          drawables: 640,
          actualSurfaceFrames: 9,
          extraUnchangedFrame: delta,
          scope:
            'Actual FrameReads dependency I/O and byte cache copies; profile stage wall-time excludes later finish_pending and final rendering. Debug9frames is not performance qualification.',
          defaultLod: 'NOT_IMPLEMENTED',
          controller3: 'NOT_IMPLEMENTED_UNAVAILABLE',
          full120Warm600x3: 'NOT_RUN',
        };
      },
    },
    {
      id: 'original-frame-read-pressure-and-inventory-assertions-explicit-fixture',
      run() {
        const pressure = join(output, 'pressure');
        mkdirSync(pressure);
        const run = spawnSync(
          'cargo',
          [
            'test',
            '--locked',
            '-p',
            'ai-game-player',
            '--bin',
            'ai-game-player',
            'animation_frame_io::pressure_tests::frame_read_pressure_and_inventory_are_fail_closed',
            '--',
            '--ignored',
            '--exact',
            '--test-threads=1',
          ],
          {
            windowsHide: true,
            encoding: 'utf8',
            timeout: 120000,
            maxBuffer: 16 * 1024 * 1024,
            env: { ...process.env, AIGAME_FRAME_PRESSURE_OUTPUT: pressure },
          },
        );
        raw('original-pressure-process', {
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert(!run.error);
        assert.equal(run.status, 0, run.stdout + run.stderr);
        assert.match(run.stdout, /1 passed; 0 failed; 0 ignored/u);
        const path = join(pressure, 'pressure.json');
        const records = JSON.parse(readFileSync(path, 'utf8'));
        files.push(path);
        assert.equal(records.length, 6);
        assert(records.every((r: { passed: boolean }) => r.passed));
        assert.deepEqual(
          records.map((r: { case: string }) => r.case),
          [
            'unchanged',
            'changed',
            'missing',
            'reread-changed',
            'entry-boundary',
            'entry-overflow',
          ],
        );
        return {
          actualOriginalCases: 1,
          pressureScenarios: 6,
          failures: 0,
          explicitExecutionSkips: 0,
          otherGlobalIgnoredCases: 'REMAIN_UNACCEPTED',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-animation-read-delivery.ts',
    'docs/design/R15-ANIMATION-FRAME-BYTES-CONTRACT.json',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
