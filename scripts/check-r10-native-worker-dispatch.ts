import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const base = resolve('artifacts/r10-native-worker-dispatch-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/ai-game-player.exe');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Worker dispatch',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const built = await new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: binary,
  engineVersion: '0.4.0-preview.1',
}).build('development');
const result = spawnSync(
  join(built.outputDirectory, built.executable),
  [
    '--package',
    join(built.outputDirectory, 'game/player-package.json'),
    '--smoke',
    '3',
    '--smoke-scheduling-probe',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 45000,
    maxBuffer: 4 * 1024 * 1024,
  },
);
writeFileSync(join(output, 'stdout.txt'), result.stdout ?? '');
writeFileSync(join(output, 'stderr.txt'), result.stderr ?? '');
assert.equal(result.error, undefined);
assert.equal(result.status, 0, result.stderr);
const smoke = JSON.parse(result.stdout.trim());
const probe = smoke.schedulingProbe;
assert.equal(probe.holdStartedAtTick, 120);
assert(probe.heldMs >= 500);
assert.equal(smoke.framesPresented, 3);
assert(smoke.ticksExecuted >= 121);
assert.deepEqual(
  probe.receipts.map((r: { sequence: number }) => r.sequence),
  [1, 2, 3, 4],
);
for (const receipt of probe.receipts)
  assert(receipt.dispatchLatencyMs <= 100, JSON.stringify(receipt));
const closing = spawnSync(
  join(built.outputDirectory, built.executable),
  [
    '--package',
    join(built.outputDirectory, 'game/player-package.json'),
    '--smoke',
    '3',
    '--smoke-scheduling-probe',
    '--smoke-scheduling-close',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 45000,
    maxBuffer: 4 * 1024 * 1024,
  },
);
writeFileSync(join(output, 'close-stdout.txt'), closing.stdout ?? '');
writeFileSync(join(output, 'close-stderr.txt'), closing.stderr ?? '');
assert.equal(closing.error, undefined);
assert.equal(closing.status, 0, closing.stderr);
const close = JSON.parse(closing.stdout.trim());
assert.equal(close.kind, 'ai-game-player/native-close-probe');
assert.equal(close.schedulingProbe.holdStartedAtTick, 120);
assert.equal(close.close.tick, 120);
assert.equal(close.close.inFlight, true);
assert.equal(close.close.ok, true);
assert(close.close.acknowledgedMs <= 100);
assert(close.close.completedMs <= 1000);
const sources = [
  binary,
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/scheduling_probe.rs',
  'crates/player/src/main.rs',
  'scripts/check-r10-native-worker-dispatch.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Real Winit dispatch and shared close path during worker-side hold; not OS input, input application, standalone cancel or full P59-03 qualification',
      smoke,
      close,
      hashes: Object.fromEntries(
        sources.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS worker-side 500ms hold and real window dispatch', output);
