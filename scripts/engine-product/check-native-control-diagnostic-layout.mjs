/** Exercise the actual sibling compute entry before a diagnostic workload. */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const runtime = resolve(process.argv[2]), app = resolve(process.argv[3]), out = resolve(process.argv[4]);
const storage = join(out, 'compute-preflight'); mkdirSync(storage);
const started = performance.now();
const child = spawn(runtime, [join(app, 'dist/electron/compute-service/host.js')], {
  windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, TMP: process.env.TMP, TEMP: process.env.TEMP,
    TMPDIR: process.env.TMPDIR, NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1' },
});
let stdout = '', stderr = '', readyMs = null, timedOut = false, failure = null;
const messages = [];
child.stdout.on('data', b => { stdout = (stdout + b).slice(-65536); });
child.stderr.on('data', b => { stderr = (stderr + b).slice(-65536); });
child.on('message', message => { messages.push(message); if (message.type === 'ready') readyMs = performance.now() - started; });
const timer = setTimeout(() => { timedOut = true; spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); }, 15000);
const exit = await new Promise(resolve => {
  child.once('error', e => { failure = String(e); resolve(null); }); child.once('close', resolve);
  child.once('spawn', () => child.send({ endpoint: '\\\\.\\pipe\\n08-native-diagnostic-' + randomUUID(), token: randomUUID() + randomUUID(), storageDirectory: storage }, e => { if (e) failure = String(e); }));
}).finally(() => clearTimeout(timer));
const result = { identity: 'native-control-diagnostic-layout/1', exit, timedOut, failure, readyMs, messages, stdout, stderr, qualification: 'NOT_RUN' };
writeFileSync(join(out, 'layout-preflight.json'), JSON.stringify(result, null, 2));
assert.equal(failure, null); assert.equal(timedOut, false); assert.equal(exit, 0, stderr);
assert(readyMs !== null && readyMs < 5000, JSON.stringify(messages));
assert.equal(messages.filter(m => m.type === 'ready').length, 1); assert(!messages.some(m => m.type === 'unavailable'));
console.log(JSON.stringify({ status: 'PASS_COMPUTE_START_AND_IDLE_RETIREMENT', readyMs }));
