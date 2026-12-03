import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';

const base = resolve('artifacts/r10-native-persistence-project-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const paths = [
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/player-build-service.ts',
  'scripts/check-r10-native-persistence-project.ts',
  'docs/testing/R10-NATIVE-PERSISTENCE-PROJECT-v1.json',
  'fixtures/r10/native-player-persistence/game.js',
  'target/debug/game-runtime.exe',
  'target/debug/ai-game-player.exe',
];
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  directoryName: 'project',
  name: 'Persistence project',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const manifestPath = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
assert.equal(
  prepareNativeProjectDefinition(project.root).command.persistence,
  undefined,
);
for (const invalid of [null, false, 'native-persistence-mailbox/999', {}]) {
  writeFileSync(
    manifestPath,
    JSON.stringify({ ...manifest, persistence: invalid }),
  );
  assert.throws(() => prepareNativeProjectDefinition(project.root), {
    code: 'NATIVE_PERSISTENCE_MODEL',
  });
}
manifest.persistence = 'native-persistence-mailbox/1';
writeFileSync(manifestPath, JSON.stringify(manifest));
const game = readFileSync(
  'fixtures/r10/native-player-persistence/game.js',
  'utf8',
).replace('exports.movement =', 'export const movement =');
writeFileSync(join(project.root, 'scripts/movement.ts'), game);
assert.equal(
  prepareNativeProjectDefinition(project.root).command.persistence,
  manifest.persistence,
);
const session = await NativeProjectSession.open(
  project.root,
  resolve('target/debug/game-runtime.exe'),
);
try {
  await session.advance([[]]);
  const checkpoint = await session.checkpoint();
  await session.restore(checkpoint);
  assert.deepEqual(await session.checkpoint(), checkpoint);
  const disabled = { ...manifest };
  delete disabled.persistence;
  writeFileSync(manifestPath, JSON.stringify(disabled));
  await assert.rejects(session.restore(checkpoint), {
    code: 'SDK_PERSISTENCE_UNAVAILABLE',
  });
  assert.deepEqual(await session.checkpoint(), checkpoint);
} finally {
  await session.close();
  writeFileSync(manifestPath, JSON.stringify(manifest));
}
const { payload } = prepareNativePlayerPackage(
  project.root,
  { id: 'fixture:authored-save', name: 'Authored persistence', version: '1' },
  'scenes/main.game.json',
  'test',
);
assert.equal(payload.runtime.native.program.persistence, manifest.persistence);
const packagePath = join(output, 'player-package.json');
writeFileSync(packagePath, JSON.stringify(payload));
const runs = [];
for (const actor of ['writer', 'reader']) {
  const result = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    [
      '--package',
      packagePath,
      '--smoke',
      '3',
      '--smoke-tick',
      '6',
      '--native-debug-controls',
    ],
    {
      cwd: output,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, LOCALAPPDATA: join(output, 'host-data') },
    },
  );
  writeFileSync(join(output, `${actor}.stdout.json`), result.stdout ?? '');
  writeFileSync(join(output, `${actor}.stderr.txt`), result.stderr ?? '');
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.ticksExecuted, 6);
  assert(receipt.framesPresented >= 3);
  assert.deepEqual(
    receipt.nativePersistence.map((r: { status: string }) => r.status),
    actor === 'writer' ? ['missing', 'saved'] : ['loaded'],
  );
  runs.push(receipt);
}
assert.deepEqual(
  runs[0].nativeDebugRender.payload,
  runs[1].nativeDebugRender.payload,
);
assert.notEqual(
  runs[0].nativeDebugRender.sessionId,
  runs[1].nativeDebugRender.sessionId,
);
assert(paths.every((p) => hash(p) === hashes[p]));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      packageHash: hash(packagePath),
      scope:
        'Source project declaration, native process checkpoint restoration and prepared Player payload in real windows; no Studio automatic dispatch or full qualification',
      runs,
    },
    null,
    2,
  ),
);
console.log('PASS', output);
