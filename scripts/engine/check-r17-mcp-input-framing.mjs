import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const preparedPath = resolve(process.argv[2]), prepared = readJson(preparedPath), profilePath = 'docs/design/R17-MCP-INPUT-FRAMING-v1.json', profile = readJson(profilePath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const seed = readJson(profile.fixture).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-input-framing'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const roots = profile.baselineCases.map((id, i) => { const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true }); return { id, root, i }; });
const artifacts = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-input-framing', 'ACTUAL_PRIVATE_INPUT_FRAME_BOUNDARIES', roots.map(({ id, root, i }) => ({ id, async run() {
  const before = workspaceFingerprint(root), launch = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null);
  const child = spawn(launch.command, launch.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...launch.env, NODE_OPTIONS: '', NODE_PATH: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '' } });
  const replies = [], wire = [], lines = createInterface({ input: child.stdout }); let stderr = '', killed = false, sentBytes = 0;
  lines.on('line', line => { wire.push(line); replies.push(JSON.parse(line)); }); child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  const closed = new Promise(r => child.once('close', (code, signal) => r({ code, signal })));
  const timer = setTimeout(() => { killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }, 20000);
  const ping = n => JSON.stringify({ jsonrpc: '2.0', id: n, method: 'ping' });
  const send = async bytes => { sentBytes += bytes.length; if (!child.stdin.write(bytes)) await once(child.stdin, 'drain'); };
  const frame = async (bytes, n) => {
    const tail = Buffer.from(ping(n)), spaces = Buffer.alloc(65536, 32); let remaining = bytes - tail.length;
    while (remaining) { const count = Math.min(remaining, spaces.length); await send(spaces.subarray(0, count)); remaining -= count; }
    await send(tail);
  };
  const waitFor = async predicate => { const until = Date.now() + 5000; while (!predicate()) { assert(Date.now() < until, JSON.stringify(replies)); await delay(5); } };
  try {
    let beforeDelimiter = [];
    if (i === 0) {
      await frame(profile.maxFrameBytes, 1); await send(Buffer.from('\n')); await waitFor(() => replies.some(r => r.id === 1));
      await frame(profile.maxFrameBytes + 1, 2); await send(Buffer.from('\n'));
    } else {
      await frame(profile.maxFrameBytes + 1, 2); await delay(500); beforeDelimiter = structuredClone(replies);
      await send(Buffer.from('\n'));
    }
    await send(Buffer.from(ping(3) + '\n')); await waitFor(() => replies.some(r => r.id === 3));
    child.stdin.end(); const exit = await closed;
    const observation = { ...exit, killed, stderr, sentBytes, replies, beforeDelimiter, sourceUnchanged: workspaceFingerprint(root) === before, performanceQualification: 'NOT_RUN' };
    const path = join(out, id + '.json'), wirePath = join(out, id + '-wire.jsonl'); writeFileSync(path, JSON.stringify(observation, null, 2)); writeFileSync(wirePath, wire.join('\n') + '\n'); artifacts.push(path, wirePath);
    assert.equal(exit.code, 0); assert.equal(killed, false); assert(observation.sourceUnchanged);
    if (i === 0) assert.deepEqual(replies.find(r => r.id === 1)?.result, {});
    assert.deepEqual(replies.find(r => r.id === 3)?.result, {});
    assert(!replies.some(r => r.id === 2), 'Oversized ping was dispatched');
    const errors = replies.filter(r => r.id === null && r.error); assert.equal(errors.length, 1); assert.equal(errors[0].error.code, -32600);
    assert.deepEqual(errors[0].error.data, { code: 'MCP_INPUT_FRAME_LIMIT', maxFrameBytes: profile.maxFrameBytes, operationStatus: 'NOT_DISPATCHED' });
    if (i === 1) assert.equal(beforeDelimiter.length, 1, 'Oversized unterminated input was not rejected before delimiter');
    return { exactBoundaryAccepted: i === 0, plusOneRejected: true, rejectedBeforeDelimiter: i === 1, recoveryPing: true, sourceUnchanged: true, sentBytes };
  } finally { clearTimeout(timer); if (child.exitCode === null) { child.kill(); await closed; } }
} })), [process.argv[1], profilePath, profile.fixture, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...roots.flatMap(r => Object.keys(seed.sourceHashes).map(p => join(r.root, p)))], () => artifacts);
