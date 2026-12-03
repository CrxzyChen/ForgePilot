import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const evidence = mkdtempSync(resolve('artifacts/runtime-test-isolation-'));
mkdirSync(join(evidence, 'projects'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
}).createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'isolation',
  name: 'Runtime test isolation',
  preset: 'empty-3d',
  initializeGit: false,
});
mkdirSync(join(project.root, 'tests'), { recursive: true });
writeFileSync(
  join(project.root, 'tests/isolated.test.json'),
  JSON.stringify({
    scene: 'scenes/main.game.json',
    ticks: 7,
    seed: 3,
  }),
);
mkdirSync(join(project.root, 'replays'), { recursive: true });
writeFileSync(
  join(project.root, 'replays/isolated.input.json'),
  JSON.stringify({
    scene: 'scenes/main.game.json',
    ticks: 9,
    seed: 5,
  }),
);
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
try {
  await registry.executeAsync('runtime.start', { ticks: 2, continuous: false });
  await registry.executeAsync('runtime.pause');
  const before = registry.snapshot().runtime;
  const trace = registry.execute('runtime.read_trace').data;
  const test = await registry.executeAsync('test.run', {
    test: 'tests/isolated.test.json',
  });
  assert.equal((test.data as { tick: number }).tick, 7);
  assert.deepEqual(
    registry.snapshot().runtime,
    before,
    'Test must not replace the live preview',
  );
  assert.deepEqual(
    registry.execute('runtime.read_trace').data,
    trace,
    'Trace must remain from the live session',
  );
  assert(
    readdirSync(join(project.root, '.aigame/local/test-results')).length > 0,
  );
  const replay = await registry.executeAsync('runtime.run_replay', {
    replay: 'replays/isolated.input.json',
  });
  assert.equal((replay.data as { tick: number }).tick, 9);
  assert.deepEqual(
    registry.snapshot().runtime,
    before,
    'Replay must not replace the live preview',
  );
  const advanced = await registry.executeAsync('runtime.advance_ticks', {
    sessionId: before.sessionId,
    generation: before.generation,
    expectedTick: before.tick,
    ticks: 3,
  });
  assert.equal((advanced.data as { tick: number }).tick, before.tick + 3);
  await assert.rejects(
    registry.executeAsync('runtime.advance_ticks', {
      sessionId: before.sessionId,
      generation: before.generation,
      expectedTick: before.tick,
      ticks: 1,
    }),
    (error: unknown) =>
      (error as { code?: string }).code === 'RUNTIME_CHECKPOINT_CONFLICT',
  );
  writeFileSync(
    join(evidence, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        beforeTick: before.tick,
        testTick: 7,
        replayTick: 9,
        afterTick: registry.snapshot().runtime.tick,
        scope:
          'Real script-host: paused session projection and trace survive isolated test/replay; report persists; public checkpoint advances; stale checkpoint rejected',
      },
      null,
      2,
    ),
  );
  console.log(evidence);
} finally {
  registry.dispose();
}
