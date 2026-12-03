import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import type { createSceneSaveFixture } from './scene-save-fixture.ts';
import { hashFile } from './evidence.ts';

export const r13PlayerTest = 'r13_scene_tests::exported_neutral_scene_journey';
export function r13PlayerBinary() {
  const candidates = readdirSync('target/release/deps')
    .filter((name) => /^ai_game_player-.*\.exe$/u.test(name))
    .map((name) => resolve('target/release/deps', name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const binary of candidates) {
    const listed = spawnSync(binary, [r13PlayerTest, '--exact', '--list'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10000,
    });
    if (listed.status === 0 && listed.stdout.includes(r13PlayerTest + ': test'))
      return binary;
  }
  throw Error(
    'Current Release Player test executable does not contain the R13 exported fixture test',
  );
}
export function runR13PlayerJourney(
  fixture: ReturnType<typeof createSceneSaveFixture>,
  directory: string,
  stage: 'switch' | 'writer' | 'reader',
) {
  mkdirSync(directory, { recursive: true });
  const framesPath = join(directory, 'frames.json');
  const frames = fixture.frames.map((frame) =>
    frame.map((input) => ({ action: input.action, value: input.value })),
  );
  writeFileSync(framesPath, JSON.stringify(frames));
  const binary = r13PlayerBinary();
  const args = [
    r13PlayerTest,
    '--exact',
    '--ignored',
    '--nocapture',
    '--test-threads=1',
  ];
  const run = spawnSync(binary, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 8 * 1024 ** 2,
    env: {
      ...process.env,
      R13_PLAYER_PACKAGE: fixture.packagePath,
      R13_PLAYER_OUTPUT: resolve(directory),
      R13_PLAYER_STAGE: stage,
    },
  });
  const commandPath = join(directory, stage + '-command.json');
  writeFileSync(
    commandPath,
    JSON.stringify(
      {
        command: [binary, ...args],
        stage,
        packagePath: fixture.packagePath,
        packageHash: hashFile(fixture.packagePath),
        framesHash: hashFile(framesPath),
        binaryHash: hashFile(binary),
        exit: run.status,
        error: run.error?.message,
        stdout: run.stdout,
        stderr: run.stderr,
      },
      null,
      2,
    ),
  );
  assert.equal(run.error, undefined);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /1 passed; 0 failed; 0 ignored/u);
  const resultPath = join(directory, stage + '-result.json');
  const result = JSON.parse(readFileSync(resultPath, 'utf8')) as {
    status: string;
    stage: string;
    pid: number;
    workerFinished: boolean;
    rows: Array<{
      elapsedMs?: number;
      completeStoredStateEqual?: boolean;
      continuationTicks?: number;
    }>;
  };
  assert.equal(result.status, 'PASS');
  assert.equal(result.stage, stage);
  assert.equal(result.workerFinished, true);
  assert.equal(result.rows.length, stage === 'switch' ? 30 : 3);
  if (stage === 'reader')
    assert(
      result.rows.every(
        (row) => row.completeStoredStateEqual && row.continuationTicks === 32,
      ),
    );
  return {
    result,
    binary,
    artifacts: [
      framesPath,
      commandPath,
      resultPath,
      ...readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name)),
    ],
    scope:
      'Current exported package, SDK and actual Player world Worker; explicit external fixture test, no window/device qualification',
  };
}
