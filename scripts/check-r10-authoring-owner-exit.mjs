import { recoverAuthoringTestScratch } from '../studio/capabilities/authoring-test-scratch.ts';
import assert from 'node:assert/strict';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

assert.equal(process.platform, 'win32');
const base = resolve('artifacts/r10-authoring-owner-exit-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'studio/capabilities/installed-authoring-test-protocol.ts',
    'studio/capabilities/authoring-parity-mcp-client.ts',
    'studio/capabilities/authoring-parity-scenario.ts',
    'target/debug/game-runtime.exe',
    'target/debug/kernelctl.exe',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'crates/compute-guard/src/main.rs',
    'crates/compute-guard/Cargo.toml',
    'studio/runtime-host/compute-process-guard.ts',
    'studio/capabilities/installed-authoring-test-worker.ts',
    'studio/capabilities/installed-authoring-test-host.ts',
    'studio/capabilities/authoring-test-scratch.ts',
    'scripts/fixtures/r10-authoring-owner-tree.mjs',
    'scripts/check-r10-authoring-owner-exit.mjs',
    'target/debug/studio-compute-guard.exe',
  ]),
];
const fingerprint = () =>
  Object.fromEntries(
    paths.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const checks = [];
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
};
for (const mode of ['legacy', 'owner', 'recipe']) {
  const child = spawn(
    process.execPath,
    [
      'scripts/fixtures/r10-authoring-owner-tree.mjs',
      mode === 'recipe' ? 'recipe-owner' : 'owner',
      mode,
    ],
    {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    },
  );
  let stderr = '',
    root,
    tree = { owner: child.pid };
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-65536);
  });
  try {
    await new Promise((resolveReady, reject) => {
      const timer = setTimeout(
        () => reject(Error(`Owner fixture readiness timeout: ${stderr}`)),
        15000,
      );
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(Error(`Owner exited ${code}: ${stderr}`));
      });
      child.on('message', (message) => {
        if (mode !== 'recipe') {
          tree = message;
          clearTimeout(timer);
          resolveReady();
        } else {
          if (message.type === 'spawned') {
            tree.worker = message.pid;
            root = message.root;
          }
          if (message.type === 'ready') tree.guard = message.guardPid;
          if (message.type === 'mcp-started') {
            tree.mcp = message.pid;
            clearTimeout(timer);
            resolveReady();
          }
        }
      });
    });
    assert(
      Object.values(tree).every(alive),
      'Fixture processes must all be live',
    );
    if (mode !== 'recipe') await delay(100); // Worker is inside the explicit 60-second synchronous wait.
    process.kill(child.pid, 'SIGKILL');
    const began = performance.now();
    if (mode === 'legacy') {
      await delay(200);
      assert(!alive(tree.owner));
      assert(
        alive(tree.worker) && alive(tree.guard) && alive(tree.leaf),
        'Parent-only guard must reproduce blocked orphan baseline',
      );
    } else {
      while (
        Object.values(tree).some(alive) &&
        performance.now() - began < 3000
      )
        await delay(10);
      assert.deepEqual(
        Object.entries(tree).filter(([, pid]) => alive(pid)),
        [],
        'Owner death left a recorded descendant alive',
      );
    }
    let recovery;
    if (root) {
      assert(
        existsSync(root),
        'Crash must leave the owned directory for recovery',
      );
      recovery = await recoverAuthoringTestScratch();
      assert(recovery.removed.includes(root));
      assert(!existsSync(root));
    }
    checks.push({
      mode,
      status: mode === 'legacy' ? 'EXPECTED_ORPHAN_BASELINE' : 'PASS',
      tree,
      elapsedMs: performance.now() - began,
      ...(root
        ? { scratch: root, scratchRecovered: !existsSync(root), recovery }
        : {}),
    });
  } catch (error) {
    writeFileSync(
      join(output, 'failure.json'),
      JSON.stringify(
        { mode, checks, tree, stderr, error: String(error) },
        null,
        2,
      ),
    );
    throw error;
  } finally {
    // Only fixture-owned identities are eligible for fallback cleanup.
    for (const pid of Object.values(tree))
      if (alive(pid)) process.kill(pid, 'SIGKILL');
    for (let i = 0; i < 100 && Object.values(tree).some(alive); i++)
      await delay(10);
    assert(Object.values(tree).every((pid) => !alive(pid)));
    if (root && existsSync(root)) {
      assert.equal(realpathSync(root), root);
      assert.equal(
        dirname(root),
        join(realpathSync(tmpdir()), 'aigame-authoring-tests-v1'),
      );
      assert(basename(root).startsWith('run-'));
      rmSync(root, { recursive: true, force: true });
    }
  }
}
assert.deepEqual(fingerprint(), hashes);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      checks,
      hashes,
      qualification: 'NOT_RUN',
      scope:
        'Windows owner exit with blocked fixture and actual source recipe worker. Crash scratch is reclaimed through the product recovery function after recorded process exit.',
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output, checks }));
