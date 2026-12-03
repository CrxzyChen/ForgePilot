import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createVisibilityProject } from '../engine/visibility-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { captureMaterialViewport } from './material-viewport-capture.ts';

/** Ordinary fresh source, actual SDK/save, independent Player processes and viewport. */
export async function visibilitySourceEvidence(
  output: string,
  files: string[],
  options: {
    create?: typeof createVisibilityProject;
    ticks?: number;
    drawables?: number;
    imageReads?: number;
    mode?: 'scene' | 'game';
  } = {},
) {
  const ticks = options.ticks ?? 7,
    drawables = options.drawables ?? 512;
  const raw = (name: string, value: unknown) => {
    const path = join(output, name + '.json');
    writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
    files.push(path);
    return path;
  };
  const fixture = (options.create ?? createVisibilityProject)(output);
  files.push(...fixture.files);
  const pkg = prepareNativePlayerPackage(
    fixture.root,
    { id: 'fixture:r15-visibility', name: 'Visibility', version: '1' },
    fixture.manifest.scene,
    '0.4.0-preview.1',
  ).payload;
  const packagePath = join(fixture.root, 'player.json');
  writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
  files.push(packagePath);
  const snapshots: RuntimeRenderSnapshot[] = [];
  const session = await NativeProjectSession.open(
    fixture.root,
    resolve('target/debug/game-runtime.exe'),
    { render: true },
  );
  let restored: NativeProjectSession | undefined;
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      assert.equal((await session.advance([[]])).failure, null);
      const snapshot = session.renderSnapshot(1, tick)!;
      assert(snapshot);
      assert.equal(snapshot.payload.drawables.length, drawables);
      snapshots.push(snapshot);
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
      const observe = join(output, 'observe-' + tick + '.json'),
        request = raw('request-' + tick, { ticks: tick, inputs: [] });
      const run = spawnSync(
        resolve('target/debug/ai-game-player.exe'),
        [
          '--package',
          packagePath,
          '--observe-runtime',
          observe,
          '--request',
          request,
        ],
        {
          windowsHide: true,
          encoding: 'utf8',
          timeout: 60000,
          maxBuffer: 8 * 1024 * 1024,
        },
      );
      raw('observe-process-' + tick, {
        exit: run.status,
        error: run.error?.message,
        stdout: run.stdout,
        stderr: run.stderr,
      });
      assert(!run.error);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      const value = JSON.parse(readFileSync(observe, 'utf8'));
      files.push(observe);
      assert.equal(value.status, 'completed');
      assert.deepEqual(value.renderSnapshot.payload, snapshot.payload);
    }
  } finally {
    await restored?.close();
    await session.close();
  }
  raw('actual-sdk-snapshots', snapshots);
  const players = [];
  for (let tick = 1; tick <= ticks; tick++) {
    const capture = join(output, 'player-' + tick + '.png');
    const run = spawnSync(
      resolve('target/debug/ai-game-player.exe'),
      [
        '--package',
        packagePath,
        '--smoke',
        '3',
        '--smoke-tick',
        String(tick),
        '--smoke-capture',
        capture,
      ],
      {
        windowsHide: true,
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    raw('surface-process-' + tick, {
      exit: run.status,
      error: run.error?.message,
      stdout: run.stdout,
      stderr: run.stderr,
    });
    assert(!run.error);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.ok, true);
    assert.equal(report.framesPresented, 3);
    assert.equal(report.capturedGpuFrame, true);
    files.push(capture);
    players.push(report);
  }
  const studio = await captureMaterialViewport(
    output,
    fixture,
    snapshots,
    files,
    raw,
    options.mode ?? 'scene',
  );
  assert.deepEqual(studio.stable.before, studio.stable.after);
  assert.equal(studio.release.owned, 0);
  assert.equal(studio.modelReads, 0);
  assert.equal(studio.activeTasks, 0);
  assert.equal(studio.reads, options.imageReads ?? 0);
  for (let tick = 1; tick <= ticks; tick++)
    files.push(join(output, 'studio-' + tick + '.png'));
  raw('source-evidence', {
    snapshots,
    players,
    studio,
    actualSdkTicks: ticks,
    independentPlayerProcesses: ticks,
    actualPlayerSurfaceFrames: ticks * 3,
    actualEngineViewportCaptures: ticks,
    restoreTick: 3,
    matchingFutureTicks: ticks - 3,
    qualification: 'PARTIAL_NOT_ACCEPTED',
    full600FrameQualification: 'NOT_RUN',
  });
  return { snapshots, players, studio, root: fixture.root };
}
