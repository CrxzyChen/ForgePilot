import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionWindowFixture } from './motion-window-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r14-physics-window', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-physics-window/run-'),
);
const files: string[] = [];
await runEngineGate(
  'R14',
  'r14-physics-navigation/1',
  'physics-window',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [0, 1].map((index) => ({
    id:
      'actual-selected-256-body-window-posted-focus-release-and-visible-input-' +
      (index ? '3d' : '2d'),
    run() {
      const fixture = createMotionWindowFixture(output, index);
      files.push(...fixture.files);
      const options = join(output, 'options-' + index + '.json');
      writeFileSync(
        options,
        JSON.stringify({
          title: 'Neutral R14 motion window',
          markerDimension: index ? '3d' : '2d',
        }),
      );
      files.push(options);
      const windowOutput = join(output, 'window-' + index);
      const child = spawnSync(
        'python',
        [
          'scripts/engine/check-runtime-window.py',
          resolve('target/release/ai-game-player.exe'),
          fixture.packagePath,
          windowOutput,
          'normal',
          options,
        ],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 150000,
          maxBuffer: 8 * 1024 * 1024,
        },
      );
      const processLog = join(output, 'process-' + index + '.json');
      writeFileSync(
        processLog,
        JSON.stringify(
          {
            exit: child.status,
            error: child.error?.message,
            stdout: child.stdout,
            stderr: child.stderr,
          },
          null,
          2,
        ),
      );
      files.push(processLog);
      files.push(
        ...readdirSync(windowOutput, { withFileTypes: true })
          .filter((f) => f.isFile())
          .map((f) => join(windowOutput, f.name)),
      );
      assert.equal(child.status, 0, child.stdout + child.stderr);
      const reportPath = join(windowOutput, 'result.json'),
        report = JSON.parse(readFileSync(reportPath, 'utf8'));
      assert.equal(report.status, 'PASS');
      assert.equal(report.focusRelease, 'PASS');
      assert.equal(report.samples.length, 120);
      assert.deepEqual(report.failures, []);
      assert.deepEqual(report.skips, []);
      assert(
        report.trace.some(
          (row: { stage: string }) => row.stage === 'present-submitted',
        ),
      );
      const debug = readFileSync(join(windowOutput, 'stderr.txt'), 'utf8')
        .split(/\r?\n/u)
        .flatMap((line) => {
          try {
            return [JSON.parse(line)];
          } catch {
            return [];
          }
        })
        .find(
          (row) =>
            row.kind === 'native-debug-observation/1' &&
            row.reason === 'window-closed',
        );
      assert(debug, 'Missing final actual window audit');
      const released = debug.inputAudit.events.filter(
        (row: { origin?: string }) => row.origin === 'focus_release',
      );
      assert.equal(released.length, 1);
      assert.equal(released[0].action, 'motion:action');
      assert.equal(released[0].value, 0);
      assert(
        debug.inputAudit.events.some(
          (row: { stage: string; sequence: number }) =>
            row.stage === 'applied' && row.sequence === released[0].sequence,
        ),
      );
      return {
        report: reportPath,
        bodies: 256,
        dimension: index ? '3d' : '2d',
        characters: index ? 32 : 0,
        agents: index ? 64 : 0,
        selectedContent: 'native-scene-physics/2',
        renderOnlyExtraObjects: 2,
        scope:
          'Actual Winit/wgpu window; posted Win32 focus transition and key events, actual SDK input plus physics velocity. No foreground takeover or physical input/photon claim',
        hardwareInput: 'NOT_RUN',
        wholeRoundQualification: 'NOT_RUN',
      };
    },
  })),
  [
    'scripts/engine/check-r14-physics-window.ts',
    'scripts/engine/motion-window-fixture.ts',
    'scripts/engine/motion-fixture.ts',
    'scripts/engine/check-runtime-window.py',
    'target/release/ai-game-player.exe',
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
