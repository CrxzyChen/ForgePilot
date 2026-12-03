import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]);
const prepared = readJson(preparedPath), profilePath = 'docs/testing/R17-MCP-OUTPUT-NATIVE-v1.json', profile = readJson(profilePath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const seed = readJson(profile.fixture).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h, p);
const roots = profile.cases.map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true });
  const path = 'tests/output.test.json', data = { status: 'completed', diagnostics: [], text: '' };
  data.text = 'x'.repeat(profile.reportBytes - Buffer.byteLength(JSON.stringify({ testRunId: 'test-run:' + '0'.repeat(24), path, result: data })));
  const report = persistRuntimeTestReport(root, path, data); assert.equal(Buffer.byteLength(report.report), profile.reportBytes);
  return { id, root, report };
});
const observer = resolve('scripts/engine/r17-stdout-observer-v2.mjs'), eventsPath = join(out, 'process-events.jsonl');
writeFileSync(eventsPath, '');
const event = value => appendFileSync(eventsPath, JSON.stringify({ ...value, unixMs: Date.now() }) + '\n');
const delay = ms => new Promise(r => setTimeout(r, ms));
const commands = createInterface({ input: process.stdin });
let run, stop;
const running = new Promise(r => { run = r; }), stopping = new Promise(r => { stop = r; });
commands.on('line', line => { const message = JSON.parse(line); if (message.command === 'run') run(); if (message.command === 'stop') stop(); });
console.log(JSON.stringify({ phase: 'observer-actor-ready' })); await running;

function launch(root, label, instrumented = false) {
  const config = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null);
  const writes = join(out, label + '-writes.jsonl'), beforeUnixMs = Date.now();
  const child = spawn(config.command, config.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
    ...process.env, ...config.env, NODE_OPTIONS: instrumented ? `--import=${pathToFileURL(observer).href}` : '', NODE_PATH: '',
    R17_STDOUT_OBSERVER: instrumented ? writes : '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
  } });
  event({ kind: 'mcp-spawn', label, pid: child.pid, beforeUnixMs, afterUnixMs: Date.now(), instrumented });
  writeFileSync(join(out, label + '-launch.json'), JSON.stringify({ ...config, cwd: root, pid: child.pid, instrumented, nodeOptions: instrumented ? `--import=${pathToFileURL(observer).href}` : '' }, null, 2));
  let stderr = '', fatalAt, killed = false, error;
  child.stderr.on('data', b => { stderr += b.toString(); if (fatalAt === undefined && stderr.includes('MCP_OUTPUT_BACKPRESSURE')) fatalAt = performance.now(); });
  child.stdin.on('error', () => {});
  child.on('error', e => { error = String(e); });
  const exited = new Promise(r => child.once('exit', (code, signal) => { event({ kind: 'mcp-exit', label, pid: child.pid, code, signal }); r({ code, signal, at: performance.now() }); }));
  const closed = new Promise(r => child.once('close', code => r(code)));
  const kill = () => {
    if (child.exitCode !== null || killed) return; killed = true;
    spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  };
  const timer = setTimeout(kill, label === 'terminal' ? profile.terminalDeadlineMs : profile.ordinaryDeadlineMs);
  return { child, exited, closed, kill, writes, clear: () => clearTimeout(timer), observation: () => ({ stderr, fatalAt, killed, error }) };
}
function readable(owned, label) {
  const lines = createInterface({ input: owned.child.stdout }), pending = new Map();
  const wirePath = join(out, label + '-wire.jsonl'); writeFileSync(wirePath, '');
  lines.on('line', line => { appendFileSync(wirePath, line + '\n'); const reply = JSON.parse(line); const p = pending.get(reply.id); pending.delete(reply.id); p?.resolve(reply); });
  owned.closed.then(() => { for (const p of pending.values()) p.reject(Error('Launcher closed: ' + owned.observation().stderr)); pending.clear(); });
  return { lines, call(id, method, params) {
    const result = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    owned.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); return result;
  } };
}
const request = report => ({ name: 'test.result', arguments: { id: report.testRunId, section: 'all' } });
function exact(reply, report) { assert.equal(reply.result.isError, false); assert.equal(reply.result.content[0].text, report.report); assert.deepEqual(reply.result.structuredContent, JSON.parse(report.report)); }
function readEvents(path) { return existsSync(path) ? readFileSync(path, 'utf8').trim().split(/\r?\n/).filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }) : []; }
const cases = roots.map(({ id, root, report }, index) => ({ id, async run() {
  const before = workspaceFingerprint(root), reportHash = hashFile(report.reportPath);
  const owned = launch(root, ['ordinary', 'responsive', 'terminal'][index], index === 1);
  let observation;
  try {
    if (index === 2) {
      owned.child.stdout.pause();
      owned.child.stdin.write(Array.from({ length: profile.requests }, (_, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: request(report) }) + '\n').join(''));
      const exit = await owned.exited; owned.clear();
      // The launcher's inherited pipe remains unread until the OS exit event.
      const digest = createHash('sha256'); let bytes = 0;
      owned.child.stdout.on('data', b => { bytes += b.length; digest.update(b); }); owned.child.stdout.resume(); await owned.closed;
      const obs = owned.observation(), diagnostics = obs.stderr.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
      observation = { ...exit, ...obs, diagnostics, fatalToExitMs: obs.fatalAt === undefined ? null : exit.at - obs.fatalAt, stdoutReadOnlyAfterExit: true, leftoverWireBytes: bytes, leftoverWireSha256: digest.digest('hex') };
      writeFileSync(join(out, id + '.json'), JSON.stringify(observation, null, 2));
      assert.equal(obs.killed, false); assert.equal(exit.code, 1); assert.equal(exit.signal, null); assert.equal(diagnostics.length, 1);
      assert.equal(diagnostics[0].code, 'MCP_OUTPUT_BACKPRESSURE'); assert.equal(diagnostics[0].operationStatus, 'MAY_HAVE_COMPLETED'); assert.equal(diagnostics[0].retry, 'RECONCILE_FIRST');
      const fresh = launch(root, 'recovery');
      try { const client = readable(fresh, 'recovery'); exact(await client.call(1, 'tools/call', request(report)), report); fresh.child.stdin.end(); assert.equal(await fresh.closed, 0); assert.equal(fresh.observation().killed, false); observation.freshReadExact = true; }
      finally { fresh.clear(); fresh.kill(); }
    } else {
      const client = readable(owned, index === 0 ? 'ordinary' : 'responsive');
      assert.deepEqual((await client.call(1, 'ping')).result, {});
      // Keep the actual launched Electron alive across multiple OS samples.
      await delay(300);
      if (index === 0) {
        for (let i = 0; i < profile.requests; i++) exact(await client.call(i + 2, 'tools/call', request(report)), report);
        observation = { exactReports: profile.requests };
      } else {
        client.lines.pause(); owned.child.stdout.pause();
        const large = client.call(2, 'tools/call', request(report));
        const deadline = Date.now() + 5000;
        while (!readEvents(owned.writes).some(e => e.event === 'submit' && e.id === 2)) { assert(Date.now() < deadline, 'Missing actual report write'); await delay(10); }
        const ping = client.call(3, 'ping'); await delay(profile.responsiveObservationMs);
        const beforeDrain = readEvents(owned.writes);
        const pingSubmittedWhileBlocked = beforeDrain.some(e => e.event === 'submit' && e.id === 3);
        const reportPending = !beforeDrain.some(e => e.event === 'callback' && e.id === 2);
        client.lines.resume(); owned.child.stdout.resume();
        const replies = await Promise.all([large, ping]); exact(replies[0], report); assert.deepEqual(replies[1].result, {});
        observation = { beforeDrain, pingSubmittedWhileBlocked, reportPending, repliesAfterDrain: 2 };
      }
      owned.child.stdin.end(); const exit = await owned.closed;
      observation = { ...observation, exit, ...owned.observation() };
      writeFileSync(join(out, id + '.json'), JSON.stringify(observation, null, 2));
      assert.equal(exit, 0); assert.equal(owned.observation().killed, false);
      if (index === 1) { assert.equal(observation.pingSubmittedWhileBlocked, true); assert.equal(observation.reportPending, true); }
    }
    assert.equal(workspaceFingerprint(root), before); assert.equal(hashFile(report.reportPath), reportHash);
    observation = { ...observation, sourceUnchanged: true, reportUnchanged: true };
    writeFileSync(join(out, id + '.json'), JSON.stringify(observation, null, 2));
    return observation;
  } finally { owned.clear(); owned.kill(); }
} }));
const result = await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-output-native', 'ACTUAL_PRIVATE_RUST_ELECTRON_OUTPUT', cases,
  [process.argv[1], preparedPath, profilePath, profile.contract, profile.failureProfile, profile.fixture, observer, 'studio/electron/engine-mcp-launch.ts', ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...roots.flatMap(f => [f.report.reportPath, ...Object.keys(seed.sourceHashes).map(p => join(f.root, p))])]);
console.log(JSON.stringify({ phase: 'observer-actor-done', exitCode: result.report.status === 'PASS' ? 0 : 1, receipt: join(result.output, 'result.json') }));
await stopping; commands.close();
