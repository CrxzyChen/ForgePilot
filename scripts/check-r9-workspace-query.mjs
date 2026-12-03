import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';
import { parseGitStatus } from '../studio/workspace/workspace-git-status.ts';

const output = mkdtempSync(resolve('artifacts/r9-workspace-query-'));
const { projects } = copySchedulingFixture(output);
const root = projects.runtime;
const git = (...args) => {
  const result = childProcess.spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
};
git('init');
git('add', '.');
git(
  '-c',
  'user.name=R9 fixture',
  '-c',
  'user.email=r9@example.invalid',
  'commit',
  '-m',
  'fixture',
);
writeFileSync(join(root, 'review.txt'), 'edited');
const unusual = '空 格 - 文件.txt';
writeFileSync(join(root, unusual), 'untracked');
const originalSpawn = childProcess.spawnSync;
const originalExec = childProcess.execFile;
let processes = 0;
childProcess.execFile = (...args) => {
  processes++;
  return originalExec(...args);
};
childProcess.spawnSync = () => {
  throw Error('Fast workspace query started a synchronous process');
};
syncBuiltinESMExports();
const { StudioCommandRegistry } =
  await import('../studio/workspace/studio-command-registry.ts');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
});
let pulses = 0;
const timer = setInterval(() => pulses++, 5);
try {
  const snapshots = await Promise.all(
    Array.from({ length: 12 }, () => registry.querySnapshot()),
  );
  assert.equal(
    processes,
    1,
    'Concurrent readers should share one in-flight query',
  );
  assert(pulses > 0, 'Event loop did not respond while waiting for Git');
  assert.equal(
    snapshots[0].files.find((file) => file.path === 'review.txt').gitStatus,
    'modified',
  );
  assert.equal(
    snapshots[0].files.find((file) => file.path === unusual).gitStatus,
    'untracked',
  );
  snapshots[0].files.length = 0;
  assert(
    snapshots[1].files.length > 0,
    'One caller mutated another caller snapshot',
  );
  writeFileSync(join(root, 'review.txt'), 'initial');
  assert.equal(
    (await registry.querySnapshot()).files.find(
      (file) => file.path === 'review.txt',
    ).gitStatus,
    'clean',
  );
  assert.equal(processes, 2, 'Completed queries must not become a stale cache');
  childProcess.spawnSync = originalSpawn;
  syncBuiltinESMExports();
  writeFileSync(join(root, 'review.txt'), 'edited again');
  assert.equal(
    registry.execute('source-control.diff', { path: 'review.txt' }).data
      .gitStatus,
    'modified',
  );
  registry.execute('source-control.stage', { path: 'review.txt' });
  assert.equal(
    registry.execute('source-control.diff', { path: 'review.txt' }).data.staged,
    true,
  );
  registry.execute('source-control.unstage', { path: 'review.txt' });
  registry.execute('source-control.restore', { path: 'review.txt' });
  assert.equal(readFileSync(join(root, 'review.txt'), 'utf8'), 'initial');
  git('add', '--', unusual);
  git(
    '-c',
    'user.name=R9 fixture',
    '-c',
    'user.email=r9@example.invalid',
    'commit',
    '-m',
    'name',
  );
  renameSync(join(root, unusual), join(root, 'renamed.txt'));
  git('add', '-A');
  childProcess.spawnSync = () => {
    throw Error('Synchronous process on snapshot path');
  };
  syncBuiltinESMExports();
  assert.equal(
    (await registry.querySnapshot()).files.find(
      (file) => file.path === 'renamed.txt',
    ).gitStatus,
    'renamed',
  );
  assert.equal(
    parseGitStatus('UU conflict.txt\0').get('conflict.txt'),
    'conflicted',
  );
  assert.equal(
    parseGitStatus('?? literal -> name\0').get('literal -> name'),
    'untracked',
  );
  const pending = registry.querySnapshot();
  registry.dispose();
  await assert.rejects(pending, { code: 'WORKSPACE_CLOSED' });
  await assert.rejects(registry.querySnapshot(), { code: 'WORKSPACE_CLOSED' });
  const files = [
    'studio/workspace/workspace-git-status.ts',
    'studio/workspace/studio-command-registry.ts',
    'studio/electron/main.ts',
    'studio/server/engine-mcp-server.ts',
    'scripts/check-r9-workspace-query.mjs',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        concurrentReads: 12,
        pulses,
        freshEdits: true,
        unicodeAndSpaceNames: true,
        arrowParsing: true,
        stagedRename: true,
        conflictParsing: true,
        callerIsolation: true,
        closedOwnerRejected: true,
        sourceControlDiffStageUnstageRestore: true,
        synchronousQueryProcesses: 0,
        sources: Object.fromEntries(
          files.map((path) => [
            path,
            createHash('sha256').update(readFileSync(path)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output }));
} finally {
  clearInterval(timer);
  registry.dispose();
  childProcess.spawnSync = originalSpawn;
  childProcess.execFile = originalExec;
  syncBuiltinESMExports();
}
