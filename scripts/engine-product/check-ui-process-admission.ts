import assert from 'node:assert/strict';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtempSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { createNativeUiClientV2 } from '../../studio/runtime-host/adapters/native-ui-client-v2.ts';
import { NativeUiProcessTransport } from '../../studio/runtime-host/adapters/native-ui-process-transport.ts';
import { createUiAudioTargetFixture } from '../engine/ui-audio-target-fixture.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const receipt = 'artifacts/engine-product/N05/current-ui-runtime-yn8F3P/result.json';
const prior = JSON.parse(readFileSync(receipt, 'utf8'));
assert.equal(prior.status, 'PASS');
for (const [p, h] of Object.entries(prior.hashes)) assert.equal(hashFile(p), h, p);
const binary = prior.cases[0].details.processBinary;
assert.equal(hashFile(binary.path), binary.sha256);
const out = mkdtempSync(resolve('artifacts/engine-product/N06/ui-process-admission-'));
const fixture = createUiAudioTargetFixture(out, false);
const deps = await build({ entryPoints: [import.meta.filename], bundle: true, packages: 'external', platform: 'node', format: 'esm', write: false, metafile: true, logLevel: 'silent' });
const absent = (pid: number | undefined) => {
  if (pid !== undefined) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
};
const empty = { childProcesses: 0, activeRequests: 0, queuedRequests: 0, queuedBytes: 0, responseBufferBytes: 0, timeoutHandles: 0 };
const controlled = (script: string, timeoutMs = 5000) => createNativeUiClientV2({
  executable: process.execPath, projectRoot: out, timeoutMs,
  transport: new NativeUiProcessTransport(process.execPath, out, ['-e', script]),
});
const limits = [
  { id: 'stdout-frame-boundary-with-backpressure-retires-process', script: "process.stdout.write('x'.repeat(8388609));process.stdin.resume()", code: 'NATIVE_CLIENT_OUTPUT' },
  { id: 'stderr-budget-retires-process', script: "process.stderr.write('x'.repeat(65537));process.stdin.resume()", code: 'NATIVE_CLIENT_STDERR_LIMIT' },
  { id: 'malformed-reply-retires-process', script: "process.stdout.write('not-json\\n');process.stdin.resume()", code: 'NATIVE_CLIENT_RESPONSE' },
  { id: 'timeout-including-worker-startup-retires-process', script: 'process.stdin.resume()', code: 'NATIVE_CLIENT_TIMEOUT', timeoutMs: 50 },
];
await runEngineGate('N06', 'engine-ui-process-admission/1', 'ui-process-admission', 'ACTUAL_UI_PROCESS_AND_TERMINAL_TRANSPORT_NOT_WINDOW_QUALIFICATION', [
  { id: 'real-ui2-open-mutate-close-reopen-never-spawns-on-main', async run() {
    const original = cp.spawn;
    let forbidden = 0;
    cp.spawn = (() => { forbidden++; throw Error('OS spawn reached main thread'); }) as typeof cp.spawn;
    syncBuiltinESMExports();
    const pids: number[] = [];
    try {
      for (let i = 0; i < 3; i++) {
        const client = createNativeUiClientV2({ executable: binary.path, projectRoot: fixture.root });
        try {
          const session = `ui-session:worker-${i}`;
          const opened = await client.request<{revision: number; nodes: unknown[]}>({ op: 'open', session, document: fixture.document, viewport: [1280,720], observe_work: false });
          assert.equal(opened.revision, 0);
          assert.equal(fixture.document.nodes.length, 204);
          assert.equal(opened.nodes.length, 24, 'Virtual list publishes only the visible nodes.');
          pids.push(client.pid!);
          const changed = await client.request<{revision: number}>({ op: 'patch', session, revision: 0, id: 'title', text: 'Worker ownership' });
          assert.equal(changed.revision, 1);
          const snapshot = await client.request<{revision: number}>({ op: 'snapshot', session, revision: 1 });
          assert.equal(snapshot.revision, 1);
        } finally { await client.dispose(); }
        assert.deepEqual(client.residency, empty); absent(client.pid);
      }
    } finally { cp.spawn = original; syncBuiltinESMExports(); }
    assert.equal(forbidden, 0);
    return { actualProcesses: pids.length, mainThreadSpawns: forbidden };
  } },
  { id: 'missing-executable-closes-worker-and-rejects-request', async run() {
    const client = createNativeUiClientV2({ executable: join(out, 'missing.exe'), projectRoot: out });
    try { await assert.rejects(client.request({op:'snapshot'}), {code:'NATIVE_CLIENT_START'}); }
    finally { await client.dispose(); }
    assert.deepEqual(client.residency, empty); absent(client.pid);
  } },
  { id: 'immediate-and-active-cancellation-await-native-exit', async run() {
    for (const active of [false, true]) {
      const client = controlled('process.stdin.resume()');
      const rejected = assert.rejects(client.request({op:'snapshot'}), {code:'NATIVE_CLIENT_DISPOSED'});
      if (active) {
        const deadline = Date.now() + 5000;
        while (client.pid === undefined && Date.now() < deadline) await new Promise(r => setTimeout(r, 5));
        assert(client.pid);
      }
      await client.dispose(); await rejected;
      assert.deepEqual(client.residency, empty); absent(client.pid);
    }
  } },
  ...limits.map(item => ({ id: item.id, async run() {
    const client = controlled(item.script, item.timeoutMs);
    try { await assert.rejects(client.request({op:'snapshot'}), {code:item.code}); }
    finally { await client.dispose(); }
    assert.deepEqual(client.residency, empty); absent(client.pid);
  } })),
], [...new Set([...Object.keys(deps.metafile.inputs), receipt, ...Object.keys(prior.hashes), binary.path,
  'studio/runtime-host/adapters/native-ui-process-worker.ts', 'scripts/build-electron.mjs',
  'docs/development/contracts/N06-UI-PROCESS-ADMISSION.md', process.execPath, ...fixture.files])]);
