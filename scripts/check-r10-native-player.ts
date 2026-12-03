import assert from 'node:assert/strict';
import {
  cpSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const evidence = resolve('artifacts/r10-native-player-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Native Player',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const service = new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  engineVersion: '0.4.0-preview.1',
});
const built = await service.build('development');
const isolated = mkdtempSync(join(tmpdir(), 'r10-native-player-'));
const binary = join(isolated, 'Player.exe');
copyFileSync(join(built.outputDirectory, built.executable), binary);
const packageFile = join(isolated, 'player-package.json');
copyFileSync(
  join(built.outputDirectory, 'game/player-package.json'),
  packageFile,
);
const capsule = JSON.parse(readFileSync(packageFile, 'utf8'));
assert.equal(capsule.schemaVersion, '2.0.0');
assert.equal(capsule.runtime.native.version, 'native-player/2');
assert.deepEqual(capsule.runtime.modules, []);
assert.equal(capsule.runtime.native.program.modules.length, 1);
const request = join(isolated, 'request.json');
writeFileSync(
  request,
  JSON.stringify({
    ticks: 3,
    inputs: [
      { tick: 0, action: 'input:move', value: 1 },
      { tick: 2, action: 'input:move', value: 0 },
    ],
  }),
);
function player(args: string[], ok = true) {
  const result = spawnSync(binary, ['--package', packageFile, ...args], {
    cwd: isolated,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 45000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, PATH: join(process.env.SystemRoot!, 'System32') },
  });
  assert.equal(result.error, undefined, String(result.error));
  if (ok) assert.equal(result.status, 0, result.stdout + result.stderr);
  else assert.notEqual(result.status, 0);
  return result;
}
const verify = JSON.parse(player(['--verify']).stdout);
assert.equal(verify.renderer, 'wgpu-game-runtime');
assert.equal(verify.ticksExecuted, 3);
const runs: Array<{
  checkpoint: unknown;
  renderSnapshot: { sessionId: string; payload: unknown };
}> = [];
for (let i = 0; i < 3; i++) {
  const path = join(isolated, `observed-${i}.json`);
  player(['--observe-runtime', path, '--request', request]);
  const result = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(result.tick, 3);
  assert.equal(result.work.moduleCompilations, 1);
  assert.equal(result.work.convertedObjects, 5);
  const actor = result.renderSnapshot.payload.drawables.find(
    (d: { objectId: string }) => d.objectId === 'fixture:actor',
  );
  assert.deepEqual(actor.transform2d.position, [2, 0]);
  if (runs.length) {
    assert.deepEqual(result.checkpoint, runs[0].checkpoint);
    assert.notEqual(
      result.renderSnapshot.sessionId,
      runs[0].renderSnapshot.sessionId,
    );
  }
  runs.push(result);
}
const native = await NativeProjectSession.open(
  project.root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
try {
  await native.advance([
    [{ action: 'input:move', phase: 'value', value: 1 }],
    [],
    [{ action: 'input:move', phase: 'value', value: 0 }],
  ]);
  assert.deepEqual(runs[0].checkpoint, await native.checkpoint());
  const normalized = (v: unknown) =>
    JSON.parse(
      JSON.stringify(v, (_k, c) =>
        typeof c === 'number' ? Math.round(c * 1e12) / 1e12 : c,
      ),
    );
  assert.deepEqual(
    normalized(runs[0].renderSnapshot.payload),
    normalized(native.renderSnapshot(1, 0)!.payload),
  );
} finally {
  await native.close();
}
const idlePath = join(isolated, 'idle.json');
player(['--observe-runtime', idlePath]);
assert.equal(
  JSON.parse(readFileSync(idlePath, 'utf8')).work.convertedObjects,
  3,
);
const bad = structuredClone(capsule);
bad.runtime.memoryBytes = 64 * 1024 * 1024;
writeFileSync(packageFile, JSON.stringify(bad));
assert.match(
  player(['--verify'], false).stderr,
  /NATIVE_PLAYER_BUDGET_UNSUPPORTED/,
);
bad.runtime.memoryBytes = capsule.runtime.memoryBytes;
bad.runtime.tickRate = 30;
writeFileSync(packageFile, JSON.stringify(bad));
assert.match(
  player(['--verify'], false).stderr,
  /NATIVE_PLAYER_BUDGET_UNSUPPORTED/,
);
bad.runtime.tickRate = capsule.runtime.tickRate;
bad.runtime.native.version = 'native-player/999';
writeFileSync(packageFile, JSON.stringify(bad));
assert.match(player(['--verify'], false).stderr, /NATIVE_PLAYER_UNSUPPORTED/);
bad.runtime.native = null;
writeFileSync(packageFile, JSON.stringify(bad));
assert.match(
  player(['--verify'], false).stderr,
  /NATIVE_PLAYER_PROGRAM_INVALID/,
);
writeFileSync(packageFile, JSON.stringify(capsule));
writeFileSync(
  request,
  JSON.stringify({
    ticks: 1,
    inputs: [{ tick: 0, action: 'input:unknown', value: 1 }],
  }),
);
assert.match(
  player(
    ['--observe-runtime', join(isolated, 'bad.json'), '--request', request],
    false,
  ).stderr,
  /NATIVE_PLAYER_INPUT_UNDECLARED/,
);
const capture = join(output, 'player.png');
const smoke = player([
  '--smoke',
  '3',
  '--smoke-tick',
  '3',
  '--smoke-capture',
  capture,
]);
writeFileSync(join(output, 'smoke.txt'), smoke.stdout + smoke.stderr);
manager.closeProject();
const legacyProject = manager.createProject({
  parentDirectory: output,
  name: 'Legacy Player',
  runtimeSdk: 'game-sdk',
  directoryName: 'legacy',
  preset: 'empty-2d',
  initializeGit: false,
});
const legacyBuild = await new StudioGameBuildService({
  projectRoot: legacyProject.root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  engineVersion: '0.4.0-preview.1',
}).build('development');
copyFileSync(
  join(legacyBuild.outputDirectory, 'game/player-package.json'),
  packageFile,
);
assert.equal(
  JSON.parse(readFileSync(packageFile, 'utf8')).schemaVersion,
  '1.0.0',
);
const legacyVerify = JSON.parse(player(['--verify']).stdout);
assert.equal(legacyVerify.renderer, 'wgpu-runtime-render-snapshot');
assert.equal(legacyVerify.scriptStatus, 'completed');
writeFileSync(packageFile, JSON.stringify(capsule));
const files = [
  'crates/player/src/native_player.rs',
  'crates/player/src/main.rs',
  'crates/engine-runtime/src/admission/mod.rs',
  'studio/workspace/player-build-service.ts',
  'studio/workspace/studio-game-build-service.ts',
  'scripts/check-r10-native-player.ts',
  'docs/testing/R10-NATIVE-PLAYER-v1.json',
  'target/debug/ai-game-player.exe',
];
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      scope:
        'Source build service, isolated directory without Node on PATH, same native checkpoint, flat 2D projection and real Player smoke; not clean-machine/full performance qualification',
      output,
      isolated,
      built,
      verify,
      legacyVerify,
      runs,
      capture,
      sources: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  'PASS native Player: ordinary build, no Node in execution PATH, three independent processes, Studio checkpoint/projection parity, resident compilation, idle cache, rejection and real window',
  output,
);
