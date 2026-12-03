import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createSelectedRenderAnimationFixture } from './selected-render-animation-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { parseAnimationSceneBinding } from '../../studio/resource-validation/animation-scene-binding-parser.js';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-selected-residency-before', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-selected-residency-before/run-'),
  ),
  files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
const deps = buildSync({
  entryPoints: [
    'scripts/engine/selected-render-animation-fixture.ts',
    'studio/workspace/project-session-service.ts',
    'studio/resource-validation/animation-scene-binding-parser.js',
  ],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  outdir: 'unused-selected-residency-before',
  metafile: true,
  logLevel: 'silent',
});
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'selected-residency-before',
  'BASELINE',
  [
    {
      id: 'actual-selected-source-basic-binding-emits1_8-and-real-parser-rejects-unimplemented1_9',
      async run() {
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
        try {
          assert.equal((await session.advance([[]])).failure, null);
          const snapshot = session.renderSnapshot(1, 1)!;
          assert.equal(snapshot.payload.drawables.length, 640);
          const animated = snapshot.payload.drawables.filter(
            (d) => d.animation,
          );
          assert.equal(animated.length, 128);
          for (const drawable of animated) {
            assert.equal(drawable.animation!.schemaVersion, '1.8.0');
            assert(parseAnimationSceneBinding(drawable.animation));
            assert.throws(
              () =>
                parseAnimationSceneBinding({
                  ...drawable.animation,
                  schemaVersion: '1.9.0',
                }),
              /ANIMATION_SCENE_BINDING_INVALID/u,
            );
          }
          raw('actual-sdk-before', snapshot);
          const candidate = structuredClone(snapshot);
          for (const drawable of candidate.payload.drawables)
            if (drawable.animation)
              (drawable.animation as { schemaVersion: string }).schemaVersion =
                '1.9.0';
          raw('unavailable-candidate', candidate);
          return {
            actualSdkTicks: 1,
            staticMeshes: 512,
            actors: 32,
            partsPerActor: 4,
            currentDerivedBinding: '1.8.0',
            unimplementedDerivedBinding: '1.9.0',
            actualParserRejections: 128,
            controller3: 'NOT_IMPLEMENTED_UNAVAILABLE',
            scope:
              'Derived presenter binding unavailable, not an authoring SDK or Game IR capability admission claim',
          };
        } finally {
          await session.close();
        }
      },
    },
    {
      id: 'independent-player-real-render-device-rejects1_9-before-successful-capture',
      run() {
        const original = JSON.parse(
          readFileSync(join(output, 'actual-sdk-before.json'), 'utf8'),
        );
        const candidate = JSON.parse(
          readFileSync(join(output, 'unavailable-candidate.json'), 'utf8'),
        );
        assert.equal(
          candidate.payload.drawables.filter(
            (d: any) => d.animation?.schemaVersion === '1.9.0',
          ).length,
          128,
        );
        assert.equal(original.payload.drawables.length, 640);
        const root = join(output, 'render-animation-4'),
          capture = join(output, 'unavailable.png');
        const run = spawnSync(
          resolve('target/debug/ai-game-player.exe'),
          [
            '--render-snapshot',
            join(output, 'unavailable-candidate.json'),
            '--asset-root',
            root,
            '--output',
            capture,
          ],
          {
            windowsHide: true,
            encoding: 'utf8',
            timeout: 60000,
            maxBuffer: 16 * 1024 * 1024,
          },
        );
        raw('player-unavailable-process', {
          exit: run.status,
          error: run.error?.message,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert(!run.error);
        assert.equal(run.status, 1, run.stdout + run.stderr);
        assert.match(
          run.stderr,
          /Invalid animation scene binding version\/path/u,
        );
        assert.equal(existsSync(capture), false);
        return {
          actualIndependentGpuSnapshotProcesses: 1,
          unsupportedBindingRejected: true,
          successfulGpuCaptures: 0,
          ordinaryWindow: 'NOT_THIS_CASE',
          full600FrameQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(deps.metafile!.inputs),
    'scripts/engine/check-r15-selected-residency-baseline.ts',
    'docs/design/R15-SELECTED-ANIMATION-RESIDENCY-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
