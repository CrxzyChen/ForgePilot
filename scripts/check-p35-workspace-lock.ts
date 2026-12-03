import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withWorkspaceWriteLock } from '../studio/workspace/workspace-write-lock.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';

assert.equal(
  process.platform,
  'win32',
  'This gate certifies Windows OS-owned locks.',
);
const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-p35-lock-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(scratch, 'projects'),
  directoryName: 'test',
  name: 'Crash recovery gate',
  preset: 'empty-3d',
  initializeGit: false,
});
const root = project.root;
const moduleUrl = pathToFileURL(
  resolve('studio/workspace/workspace-write-lock.ts'),
).href;
const pendingPath = join(
  root,
  '.aigame/local/pending-workspace-transaction.json',
);
const file = join(root, 'recovery.txt');
const held = `import {withWorkspaceWriteLock as lock} from ${JSON.stringify(moduleUrl)};`;
const initial = performance.now();
for (let index = 0; index < 100; index++)
  withWorkspaceWriteLock(root, () => undefined);
const hundredLocksMs = performance.now() - initial;
// Ordinary brief cross-process writes should queue, not fail the tool call.
const transient = spawn(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    `${held} lock(${JSON.stringify(root)},()=>{process.stdout.write('READY');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,150);});`,
  ],
  { windowsHide: true },
);
const transientExit = once(transient, 'exit');
await once(transient.stdout, 'data');
withWorkspaceWriteLock(root, () => undefined);
await transientExit;
withWorkspaceWriteLock(root, () => {
  const child = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `${held} try {lock(${JSON.stringify(root)},()=>{});process.exit(2)} catch(e) {console.log(e.code)}`,
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 5000 },
  );
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /WORKSPACE_WRITE_BUSY/);
  assert.throws(() => withWorkspaceWriteLock(root, () => undefined), {
    code: 'WORKSPACE_WRITE_BUSY',
  });
});
for (const phase of ['prepared', 'applied']) {
  const entry = {
    id: `crash-${phase}`,
    label: 'Crash fixture',
    createdAt: new Date().toISOString(),
    before: [{ path: 'recovery.txt', content: 'before' }],
    after: [{ path: 'recovery.txt', content: 'after' }],
  };
  const script = `${held} import {writeFileSync} from 'node:fs'; lock(${JSON.stringify(root)},()=>{ writeFileSync(${JSON.stringify(pendingPath)},${JSON.stringify(JSON.stringify({ schemaVersion: '1.0.0', phase, entry }))}); writeFileSync(${JSON.stringify(file)},'after'); process.stdout.write('READY'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000); });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    windowsHide: true,
  });
  const ready = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw new Error('Owner exited before holding lock');
    }),
  ]);
  assert.match(String(ready[0]), /READY/);
  child.kill();
  await once(child, 'exit');
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  registry.dispose();
  assert.equal(
    readFileSync(file, 'utf8'),
    phase === 'prepared' ? 'before' : 'after',
  );
  assert.equal(existsSync(pendingPath), false);
  withWorkspaceWriteLock(root, () => undefined);
}
const legacy = join(root, '.aigame/local/workspace-write.lock');
writeFileSync(
  legacy,
  JSON.stringify({ schemaVersion: '1.0.0', token: 'live', pid: process.pid }),
);
assert.throws(() => withWorkspaceWriteLock(root, () => undefined), {
  code: 'WORKSPACE_WRITE_BUSY',
});
const dead = spawnSync(process.execPath, ['-e', ''], { windowsHide: true });
assert.equal(dead.status, 0);
writeFileSync(
  legacy,
  JSON.stringify({ schemaVersion: '1.0.0', token: 'exited', pid: dead.pid }),
);
withWorkspaceWriteLock(root, () => undefined);
assert.equal(existsSync(legacy), false);
assert.equal(
  readdirSync(join(root, '.aigame/local')).filter((name) =>
    name.startsWith('workspace-write.lock.recovered-'),
  ).length,
  1,
);
console.log(
  JSON.stringify({
    gate: 'P35 Windows workspace crash recovery',
    crossProcessExclusion: true,
    forcedExitPreparedRollback: true,
    forcedExitAppliedRecovery: true,
    legacyLiveOwnerPreserved: true,
    legacyDeadOwnerArchived: true,
    hundredLocksMs,
    result: 'passed',
  }),
);
