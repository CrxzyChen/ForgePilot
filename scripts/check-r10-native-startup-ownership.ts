import assert from 'node:assert/strict';
import { mock } from 'node:test';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readNativePhysicalActions } from '../studio/runtime-host/native-physical-actions.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
let gate:
  | {
      entered: ReturnType<typeof deferred>;
      release: ReturnType<typeof deferred>;
    }
  | undefined;
(mock as any).module(
  import.meta.resolve('../studio/runtime-host/native-physical-actions.ts'),
  {
    namedExports: {
      readNativePhysicalActions: async (
        ...args: Parameters<typeof readNativePhysicalActions>
      ) => {
        const current = gate;
        gate = undefined;
        const actions = await readNativePhysicalActions(...args);
        if (current) {
          current.entered.resolve();
          await current.release.promise;
        }
        return actions;
      },
    },
  },
);
const { NativeStudioRuntime } =
  await import('../studio/workspace/runtime-control-service.ts');
const base = resolve('artifacts/r10-native-startup-ownership-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: out,
  directoryName: 'project',
  name: 'Startup ownership',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(resolve('fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
const path = join(project.root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(path, 'utf8'));
manifest.persistence = 'native-persistence-mailbox/1';
writeFileSync(path, JSON.stringify(manifest));
writeFileSync(
  join(project.root, 'input/actions.json'),
  JSON.stringify({ actions: [{ id: 'input:move', bindings: ['ArrowRight'] }] }),
);
const files = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-native-startup-ownership.ts',
  'docs/testing/R10-NATIVE-STARTUP-OWNERSHIP-v1.json',
  'target/debug/game-runtime.exe',
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const hosts: NativeSessionHost[] = [];
const open = NativeSessionHost.open;
NativeSessionHost.open = async (...args) => {
  const host = await open(...args);
  hosts.push(host);
  return host;
};
const rows = [];
let status = 'FAIL',
  failure: string | undefined;
try {
  for (let repetition = 0; repetition < 3; repetition++)
    for (const mode of ['stop', 'restart']) {
      const runtime = new NativeStudioRuntime(
        project.root,
        resolve('target/debug/game-runtime.exe'),
        () => {},
      );
      const current = { entered: deferred(), release: deferred() };
      gate = current;
      const starting = runtime
        .execute('runtime.start', { ticks: 1, continuous: false })
        .then(
          () => null,
          (e) => e,
        );
      try {
        await current.entered.promise;
        const oldPid = hosts.at(-1)!.pid!;
        if (mode === 'stop') await runtime.stop();
        else
          await runtime.execute('runtime.restart', {
            ticks: 1,
            continuous: false,
          });
        assert.throws(
          () => process.kill(oldPid, 0),
          `Native process ${oldPid} survived ${mode} during preparation`,
        );
        const before = runtime.summary();
        current.release.resolve();
        assert.equal((await starting)?.code, 'RUNTIME_SESSION_STALE');
        assert.equal(
          runtime.summary().status,
          mode === 'stop' ? 'stopped' : 'paused',
        );
        assert.equal(runtime.summary().sessionId, before.sessionId);
        assert.equal(runtime.summary().generation, before.generation);
        if (mode === 'restart') {
          await runtime.execute('runtime.step_tick', {});
          assert.equal(runtime.summary().tick, 2);
        }
        rows.push({ repetition, mode, oldPid, status: 'PASS' });
      } finally {
        current.release.resolve();
        await starting;
        await runtime.stop();
      }
    }
  assert.deepEqual(fingerprint(), hashes);
  status = 'PASS';
} catch (error) {
  failure = String(error);
} finally {
  NativeSessionHost.open = open;
  await Promise.all(hosts.map((h) => h.close()));
  await NativeSessionHost.shutdownIdleWorkers();
  mock.restoreAll();
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    { status, qualification: 'NOT_RUN', hashes, rows, failure },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output: out, failure }));
assert.equal(status, 'PASS', failure);
