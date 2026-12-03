import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
assert.equal(
  process.platform,
  'win32',
  'This gate proves Windows Job Object lifetime only',
);
const output = mkdtempSync(resolve('artifacts/r9-compute-process-guard-'));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
};
const checks = [];
for (const victim of ['parent', 'guard']) {
  const child = spawn(
    process.execPath,
    ['scripts/fixtures/r9-compute-guard-tree.mjs'],
    {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    },
  );
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  let tree;
  try {
    tree = await new Promise((resolveReady, reject) => {
      const timer = setTimeout(
        () => reject(Error(`Guard fixture timed out: ${stderr}`)),
        8000,
      );
      child.once('message', (message) => {
        clearTimeout(timer);
        resolveReady(message);
      });
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(Error(`Fixture exited ${code}: ${stderr}`));
      });
    });
    assert.equal(tree.parent, child.pid);
    assert(
      Object.values(tree).every(alive),
      'All owned tree processes must be running before the test',
    );
    const started = performance.now();
    process.kill(tree[victim], 'SIGKILL');
    while (
      Object.values(tree).some(alive) &&
      performance.now() - started < 1000
    )
      await delay(10);
    const remaining = Object.entries(tree).filter(([, pid]) => alive(pid));
    assert.deepEqual(
      remaining,
      [],
      'A tracked descendant survived its service/guard',
    );
    checks.push({
      victim,
      stopMs: performance.now() - started,
      tree,
      passed: true,
    });
  } finally {
    for (const pid of Object.values(tree ?? { parent: child.pid })) {
      if (alive(pid)) process.kill(pid, 'SIGKILL');
    }
  }
}
const sources = [
  'crates/compute-guard/src/main.rs',
  'crates/compute-guard/Cargo.toml',
  'studio/runtime-host/compute-process-guard.ts',
  'studio/workspace/compute-service-host.ts',
  'scripts/fixtures/r9-compute-guard-tree.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      checks,
      platform: process.platform,
      node: process.version,
      nativeGuardSha256: createHash('sha256')
        .update(readFileSync('target/debug/studio-compute-guard.exe'))
        .digest('hex'),
      sources: Object.fromEntries(
        sources.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output, checks }));
