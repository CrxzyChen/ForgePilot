import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createSelectedRenderAnimationFixture } from './selected-render-animation-fixture.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-animation-read-before', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-animation-read-before/run-'),
);
const files: string[] = [];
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
  outdir: 'unused-animation-read-before',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'animation-read-before',
  'BASELINE',
  [
    {
      id: 'actual512static32actor-four-part-unchanged-window-frame-read-and-copy-work-before',
      run() {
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
        assert(delta.physicalReads >= 4);
        assert(delta.physicalBytes > 0);
        assert(delta.frameCacheCopyBytes > 0);
        raw('actual-window-before', rows);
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
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-animation-read-baseline.ts',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
