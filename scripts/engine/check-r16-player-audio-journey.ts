import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const sourcePath = process.argv[2],
  observerPath = process.argv[3];
const cursorTrace = process.argv.includes('--cursor-trace');
assert(
  sourcePath && observerPath,
  'Pass frozen public journey and instrumented observer receipts',
);
const sources = [sourcePath, observerPath].map((path) => {
  const r = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(r.status, 'PASS');
  assert.deepEqual(r.changedInputs, []);
  assert.deepEqual(r.skips, []);
  for (const [p, h] of Object.entries({ ...r.hashes, ...r.artifactHashes }))
    assert.equal(hashFile(p), h, p);
  return r;
});
const project = sources[0].cases[0].details;
const observer = join(
  sources[1].cases[0].details.root,
  'target/debug/r16-wasapi-packet-observer.exe',
);
mkdirSync('artifacts/engine-functional/r16-player-audio-journey', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-player-audio-journey/run-'),
);
const destination = join(out, 'capture'),
  files: string[] = [];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  cursorTrace
    ? 'player-audio-cursor-journey-capture'
    : 'player-audio-journey-capture',
  'ORDINARY_DEBUG_PLAYER_CONTINUOUS_ENDPOINT_CAPTURE_NOT_FULL_QUALIFICATION',
  [
    {
      id: 'ordinary-owned-window-frozen-SDK-700ticks-and-continuous-WASAPI-packets',
      run() {
        const args = [
          'scripts/engine/capture-r16-player-audio-journey.py',
          project.player,
          project.package,
          observer,
          destination,
          ...(cursorTrace ? ['--cursor-trace'] : []),
        ];
        const run = spawnSync('python', args, {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 60000,
        });
        const processPath = join(out, 'process.json');
        writeFileSync(
          processPath,
          JSON.stringify(
            {
              command: ['python', ...args],
              status: run.status,
              error: run.error?.message,
              stdout: run.stdout,
              stderr: run.stderr,
            },
            null,
            2,
          ),
        );
        files.push(processPath);
        if (existsSync(destination))
          files.push(
            ...readdirSync(destination, {
              recursive: true,
              withFileTypes: true,
            })
              .filter((e) => e.isFile())
              .map((e) => join(e.parentPath, e.name)),
          );
        assert.equal(run.status, 0, run.stdout + run.stderr);
        const report = JSON.parse(
          readFileSync(join(destination, 'result.json'), 'utf8'),
        );
        assert.equal(report.status, 'CAPTURED_NOT_QUALIFIED');
        assert(report.lastTick >= 700);
        if (cursorTrace) {
          assert.equal(report.cursorTrace.status, 'complete');
          assert.equal(report.cursorTrace.truncated, false);
          assert.equal(report.cursorTrace.retired, true);
        }
        const capture = JSON.parse(
          readFileSync(join(destination, 'loopback/capture.json'), 'utf8'),
        );
        assert.deepEqual(capture.errors, []);
        assert.equal(capture.overrun, false);
        assert(capture.packets.length > 100);
        return {
          destination,
          pid: report.pid,
          lastTick: report.lastTick,
          packets: capture.packets.length,
          samples: capture.samples,
          sourceRoot: project.root,
          profile: project.profile,
          cursorTrace: cursorTrace
            ? {
                records: report.cursorTrace.records.length,
                status: report.cursorTrace.status,
              }
            : null,
          scope:
            'Actual ordinary SDK journey/endpoint raw data. Gain/stereo/transition/seek-clock and full Release qualification are not inferred from capture completion.',
        };
      },
    },
  ],
  [
    process.argv[1]!,
    sourcePath,
    observerPath,
    'scripts/engine/capture-r16-player-audio-journey.py',
    'docs/design/R16-MEASUREMENT-CONTRACT.json',
    ...new Set(
      sources.flatMap((r) => [
        ...Object.keys(r.hashes),
        ...Object.keys(r.artifactHashes),
      ]),
    ),
  ],
  () => files,
);
