import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]), prepared = readJson(preparedPath);
const profilePath = 'docs/testing/R17-MEDIA-MEMORY-BASELINE-v1.json', profile = readJson(profilePath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.copied, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const seed = readJson(profile.fixture).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h, p);
const fixture = readJson(profile.archiveFixture);
const frameSource = Object.keys(fixture.hashes).find(p => p.includes('project-0') && p.endsWith('native-window.png'));
const receiptSource = Object.keys(fixture.hashes).find(p => p.includes('project-0') && /package-verifications[\\/][a-f0-9]{64}\.json$/.test(p));
for (const p of [frameSource, receiptSource]) assert.equal(hashFile(p), fixture.hashes[p]);
const receipt = readJson(receiptSource), wireOracle = readJson(profile.wireOracle);
const oraclePath = Object.keys(wireOracle.artifactHashes).find(p => p.endsWith('exact32MiB-wire.jsonl'));
assert.equal(hashFile(oraclePath), wireOracle.artifactHashes[oraclePath]);
const oracle = readFileSync(oraclePath), start = Buffer.from('{"jsonrpc":"2.0","id":1,'); assert(oracle.subarray(0, start.length).equals(start));
const suffix = oracle.subarray(start.length), count = profile.warmRequests + profile.measuredRequests;
const expected = Array.from({ length: count }, (_, i) => {
  const prefix = Buffer.from(`{"jsonrpc":"2.0","id":${i + 1},`);
  return { bytes: prefix.length + suffix.length, hash: createHash('sha256').update(prefix).update(suffix).digest('hex') };
});
const projects = profile.cases.map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, '.aigame/local/package-verifications/run-abcdef'), { recursive: true });
  const frame = join(root, receipt.frame.path), document = join(root, '.aigame/local/package-verifications', receipt.verificationId.slice(21) + '.json'); cpSync(frameSource, frame); cpSync(receiptSource, document);
  return { id, root, frame, document };
});
const eventsPath = join(out, 'process-events.jsonl'); writeFileSync(eventsPath, '');
const event = v => appendFileSync(eventsPath, JSON.stringify({ ...v, unixMs: Date.now() }) + '\n');
const commands = createInterface({ input: process.stdin }); let run, stop;
const running = new Promise(r => { run = r; }), stopping = new Promise(r => { stop = r; });
commands.on('line', line => { const value = JSON.parse(line); if (value.command === 'run') run(); if (value.command === 'stop') stop(); });
console.log(JSON.stringify({ phase: 'observer-actor-ready' })); await running;
const outputs = [];
const gate = await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-media-memory', 'MEDIA_MEMORY_FUNCTIONAL_LOAD', projects.map(({ id, root, frame, document }) => ({ id, async run() {
  const before = workspaceFingerprint(root), launch = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null), beforeUnixMs = Date.now();
  const child = spawn(launch.command, launch.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...launch.env, NODE_OPTIONS: '', NODE_PATH: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '' } });
  event({ kind: 'mcp-spawn', label: id, pid: child.pid, beforeUnixMs, afterUnixMs: Date.now() });
  const rows = []; let pending, hasher = createHash('sha256'), received = 0, stderr = '', killed = false;
  const closed = new Promise(r => child.once('close', (code, signal) => { event({ kind: 'mcp-close', label: id, pid: child.pid, code, signal }); pending?.reject(Error(`Early MCP exit ${code}`)); r({ code, signal }); }));
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  child.stdout.on('data', chunk => {
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start), next = end < 0 ? chunk.length : end + 1;
      hasher.update(chunk.subarray(start, next)); received += next - start; start = next;
      if (end >= 0) {
        const response = { bytes: received, hash: hasher.digest('hex'), finishedAt: Date.now() };
        hasher = createHash('sha256'); received = 0;
        if (!pending) throw Error('Unexpected media frame'); const owner = pending; pending = undefined; owner.resolve(response);
      }
    }
  });
  const watchdog = setTimeout(() => { killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }, 60000);
  try {
    for (let i = 0; i < count; i++) {
      const reply = new Promise((resolveReply, reject) => { pending = { resolve: resolveReply, reject }; });
      const startedAt = Date.now(); event({ kind: 'request-start', label: id, request: i + 1, warm: i < profile.warmRequests });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: 'build.read_verification', arguments: { id: receipt.verificationId } } }) + '\n');
      const response = await reply;
      assert.equal(response.bytes, expected[i].bytes); assert.equal(response.hash, expected[i].hash);
      event({ kind: 'reply-complete', label: id, request: i + 1, finishedAt: response.finishedAt });
      await delay(profile.betweenReplyIdleMs);
      const idleEndedAt = Date.now();
      rows.push({ request: i + 1, warm: i < profile.warmRequests, startedAt, ...response, expected: expected[i], idleEndedAt });
      event({ kind: 'idle-end', label: id, request: i + 1, idleEndedAt });
    }
    child.stdin.end(); const exit = await closed;
    const result = { ...exit, killed, stderr, requests: rows, sourceUnchanged: workspaceFingerprint(root) === before, archiveUnchanged: hashFile(frame) === hashFile(frameSource) && hashFile(document) === hashFile(receiptSource), qualification: 'NOT_RUN', packageExecution: 'NOT_RUN' };
    const path = join(out, id + '.json'); writeFileSync(path, JSON.stringify(result, null, 2)); outputs.push(path);
    assert.equal(exit.code, 0); assert(!killed && result.sourceUnchanged && result.archiveUnchanged); assert.equal(rows.length, count);
    return { warmRequests: profile.warmRequests, measuredRequests: profile.measuredRequests, repliesHashVerified: rows.length, sourceUnchanged: true, archiveUnchanged: true, qualification: 'NOT_RUN' };
  } finally { clearTimeout(watchdog); if (child.exitCode === null) { child.kill(); await closed; } }
} })), [process.argv[1], profilePath, profile.fixture, profile.archiveFixture, profile.wireOracle, frameSource, receiptSource, oraclePath, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...projects.flatMap(p => [p.frame, p.document, ...Object.keys(seed.sourceHashes).map(f => join(p.root, f))])], () => outputs);
console.log(JSON.stringify({ phase: 'observer-actor-done', exitCode: gate.report.status === 'PASS' ? 0 : 1, receipt: join(gate.output, 'result.json') })); await stopping; commands.close();
