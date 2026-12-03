import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { engineMcpLaunch } from '../../studio/electron/engine-mcp-launch.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparedPath = resolve(process.argv[2]), prepared = readJson(preparedPath);
for (const [p, h] of Object.entries({ ...prepared.sources, ...prepared.hashes })) assert.equal(hashFile(p), h, p);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixturePath).presets.find(p => p.preset === '3d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h, p);
const baselinePath = 'artifacts/engine-functional/R17/P88-02-mcp-observation-progress/run-KPSsgb/result.json';
const baseline = readJson(baselinePath), modelPath = 'models/progress.model.json';
const source = Object.keys(baseline.hashes).find(p => p.endsWith('project-0\\models\\progress.model.json'));
assert(source); assert.equal(hashFile(source), baseline.hashes[source]);
const base = resolve('artifacts/engine-functional/r17-mcp-observation-progress-regression'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const projects = ['no-token', 'invalid-selection', 'invalid-token'].map((id, i) => {
  const root = join(out, `project-${i}`); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'models'), { recursive: true }); cpSync(source, join(root, modelPath)); return { id, i, root };
});
const artifacts = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-observation-progress-regression', 'REAL_OBSERVATION_TOKEN_AND_FAILURE_REGRESSION', projects.map(({ id, i, root }) => ({ id, async run() {
  const before = workspaceFingerprint(root), launch = engineMcpLaunch(prepared.applicationRoot, prepared.runtimeExecutable, '', null);
  const child = spawn(launch.command, launch.args, { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...launch.env, NODE_OPTIONS: '', NODE_PATH: '', AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, `service-${i}`) } });
  const events = [], wire = [], lines = createInterface({ input: child.stdout }); let stderr = '', killed = false;
  const closed = new Promise(r => child.once('close', (code, signal) => r({ code, signal })));
  child.stderr.on('data', b => { stderr += b.toString(); }); child.stdin.on('error', () => {});
  const finished = new Promise(r => lines.on('line', line => { wire.push(line); const event = JSON.parse(line); events.push(event); if (event.id === 1 || event.id === null) r(event); }));
  const watchdog = setTimeout(() => { killed = true; spawn(join(process.env.SystemRoot, 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); }, 45000);
  try {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'model.observe', arguments: { path: modelPath, expectedSourceHash: hashFile(source), views: i === 1 ? ['front', 'front'] : ['front'] }, ...(i === 0 ? {} : { _meta: { progressToken: i === 1 ? 'invalid-selection' : 'x'.repeat(4097) } }) } }) + '\n');
    const reply = await Promise.race([finished, closed.then(exit => { throw Error(`Early MCP exit ${JSON.stringify(exit)} ${stderr}`); })]);
    child.stdin.end(); const exit = await closed;
    const observation = { ...exit, killed, stderr, sourceUnchanged: workspaceFingerprint(root) === before, events: events.length, progressCount: events.filter(e => e.method === 'notifications/progress').length, imageCount: reply.result?.content?.filter(c => c.type === 'image').length ?? 0, toolError: reply.result?.isError ?? null, errorCode: reply.error?.code ?? reply.result?.structuredContent?.code ?? null, qualification: 'NOT_RUN' };
    const path = join(out, `${id}.json`), raw = join(out, `${id}-wire.jsonl`); writeFileSync(path, JSON.stringify(observation, null, 2)); writeFileSync(raw, wire.join('\n') + '\n'); artifacts.push(path, raw);
    assert.equal(exit.code, 0); assert(!killed); assert(observation.sourceUnchanged); assert.equal(observation.events, 1); assert.equal(observation.progressCount, 0);
    if (i === 0) { assert.equal(observation.toolError, false); assert.equal(observation.imageCount, 1); }
    else { assert.equal(observation.imageCount, 0); assert.equal(observation.errorCode, i === 1 ? 'MODEL_OBSERVATION_VIEWS' : -32600); }
    return observation;
  } finally { clearTimeout(watchdog); if (child.exitCode === null) { child.kill(); await closed; } }
} })), [process.argv[1], fixturePath, baselinePath, source, preparedPath, ...Object.keys(prepared.sources), ...Object.keys(prepared.hashes), ...projects.flatMap(p => [...Object.keys(seed.sourceHashes).map(f => join(p.root, f)), join(p.root, modelPath)])], () => artifacts);
