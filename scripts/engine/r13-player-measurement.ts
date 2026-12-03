import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { createSceneSaveFixture } from './scene-save-fixture.ts';
import { r13PlayerBinary, r13PlayerTest } from './r13-player-journey.ts';
import { processObservation } from './reference-machine.ts';
import { hashFile } from './evidence.ts';

/** Cold measurement boundary in the actual exported-package Player Worker test. */
export async function measureR13PlayerJourney(
  fixture: ReturnType<typeof createSceneSaveFixture>,
  directory: string,
) {
  mkdirSync(directory, { recursive: true });
  const framesPath = join(directory, 'frames.json');
  writeFileSync(
    framesPath,
    JSON.stringify(
      fixture.frames.map((frame) =>
        frame.map((input) => ({ action: input.action, value: input.value })),
      ),
    ),
  );
  const binary = r13PlayerBinary();
  const args = [
    r13PlayerTest,
    '--exact',
    '--ignored',
    '--nocapture',
    '--test-threads=1',
  ];
  const child = spawn(binary, args, {
    windowsHide: true,
    env: {
      ...process.env,
      R13_PLAYER_PACKAGE: fixture.packagePath,
      R13_PLAYER_OUTPUT: resolve(directory),
      R13_PLAYER_STAGE: 'switch',
      R13_PLAYER_OBSERVE: '1',
    },
  });
  let stdout = '',
    stderr = '',
    done = false;
  const completion = new Promise<{ exit: number | null; error?: string }>(
    (yes) => {
      child.on('error', (error) => {
        done = true;
        yes({ exit: null, error: error.message });
      });
      child.on('close', (exit) => {
        done = true;
        yes({ exit });
      });
    },
  );
  child.stdout.on('data', (bytes) => {
    stdout += bytes.toString();
  });
  child.stderr.on('data', (bytes) => {
    stderr += bytes.toString();
  });
  const memory: Record<string, ReturnType<typeof processObservation>> = {};
  const started = performance.now();
  try {
    while (!done) {
      for (const phase of ['warm', 'final']) {
        const ready = join(directory, `observe-${phase}.json`);
        if (!memory[phase] && existsSync(ready)) {
          const request = JSON.parse(readFileSync(ready, 'utf8'));
          assert.equal(request.phase, phase);
          assert.equal(request.pid, child.pid);
          memory[phase] = processObservation(request.pid);
          writeFileSync(
            join(directory, `observed-${phase}.json`),
            JSON.stringify(memory[phase]),
          );
        }
      }
      assert(
        performance.now() - started < 120000,
        'Player measurement timed out',
      );
      await setTimeout(20);
    }
    const command = {
      binary,
      args,
      binaryHash: hashFile(binary),
      packageHash: hashFile(fixture.packagePath),
      framesHash: hashFile(framesPath),
      ...(await completion),
      stdout,
      stderr,
    };
    writeFileSync(
      join(directory, 'command.json'),
      JSON.stringify(command, null, 2),
    );
    assert.equal(command.error, undefined);
    assert.equal(command.exit, 0, stdout + stderr);
    assert.match(stdout, /1 passed; 0 failed; 0 ignored/u);
    const report = JSON.parse(
      readFileSync(join(directory, 'switch-result.json'), 'utf8'),
    ) as {
      status: string;
      pid: number;
      workerFinished: boolean;
      coldReadyMs: number[];
      closeMs: number[];
      rows: Array<{
        index: number;
        target: number;
        elapsedMs: number;
        saveMs: number;
        loadMs: number;
      }>;
    };
    assert.equal(report.status, 'PASS');
    assert.equal(report.pid, child.pid);
    assert.equal(report.workerFinished, true);
    assert.equal(report.rows.length, 30);
    assert.equal(report.coldReadyMs.length, 1);
    assert.equal(report.closeMs.length, 1);
    assert(memory.warm && memory.final);
    return {
      report,
      memory,
      artifacts: readdirSync(directory, {
        recursive: true,
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name)),
      scope:
        'ordinary exported-package Player Worker; observer acknowledges idle boundaries outside measured operations; no window/GPU/audio-device claim',
    };
  } finally {
    if (!done) child.kill();
    await completion;
  }
}
