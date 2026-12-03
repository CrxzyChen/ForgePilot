import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contractPath = 'docs/design/R17-MCP-WIRE-CONTRACT-v1.json';
const contract = readJson<{ baselineCases: string[] }>(contractPath);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-wire'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const player = resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe'), font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const testPath = 'tests/wire.test.json';
const projects = contract.baselineCases.map((id, index) => {
  const root = join(out, id); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'tests'), { recursive: true });
  writeFileSync(join(root, testPath), JSON.stringify({ version: 'native-project-test/1', ticks: 1, seed: 1701, assertions: [{ id: 'assert:root', tick: 1, target: { objectId: 'fixture:root' }, operator: 'exists' }] }));
  const request = { jsonrpc: '2.0', id: index === 0 ? 'x'.repeat(1024 * 1024) : index === 2 ? { invalid: true } : 1, method: 'tools/call', params: { name: 'test.run', arguments: { path: testPath }, ...(index === 1 ? { _meta: { progressToken: 'x'.repeat(4096) } } : {}) } };
  const requestPath = join(out, id + '-request.json'); writeFileSync(requestPath, JSON.stringify(request));
  return { id, root, request, requestPath };
});
const artifacts: string[] = [], observations: unknown[] = [];
const cases = projects.map(p => ({ id: p.id, async run() {
  const before = workspaceFingerprint(p.root);
  const child = spawn(process.execPath, [resolve('studio/server/engine-mcp-server.ts'), '--project', p.root], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'), AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'), AIGAME_STUDIO_GAME_RUNTIME: player, AIGAME_STUDIO_UI_FONT: font } });
  let stderr = '', total = 0; const rows: string[] = []; const queue: Array<{ resolve: (line: string) => void; reject: (e: Error) => void }> = [];
  child.stderr.on('data', b => { stderr = (stderr + b.toString()).slice(-65536); });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => { total += Buffer.byteLength(line) + 1; if (total > 8 * 1024 * 1024) { child.kill(); return; } rows.push(line); if ('id' in JSON.parse(line)) queue.shift()?.resolve(line); });
  const closed = new Promise<number | null>(resolve => child.on('close', code => { for (const pending of queue.splice(0)) pending.reject(Error('MCP closed: ' + code)); resolve(code); }));
  const call = (request: unknown) => new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(Error('MCP request timed out')); }, 30000);
    queue.push({ resolve: line => { clearTimeout(timer); resolve(line); }, reject: e => { clearTimeout(timer); reject(e); } });
    child.stdin.write(JSON.stringify(request) + '\n');
  });
  try {
    const wire = await call(p.request), reply = JSON.parse(wire);
    const reportRoot = join(p.root, '.aigame/local/test-results'); const beforeRecoveryReports = existsSync(reportRoot) ? readdirSync(reportRoot).filter(f => f.endsWith('.json')).length : 0;
    const recovery = JSON.parse(await call({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'test.run', arguments: { path: testPath } } }));
    assert.equal(recovery.result.structuredContent.passed, true);
    observations.push({ id: p.id, responseBytes: Buffer.byteLength(wire) + 1, beforeRecoveryReports, recoveryPassed: true, replyErrorCode: reply.error?.code, replyId: reply.id === null ? null : typeof reply.id });
    assert.equal(reply.error?.code, -32600); assert.equal(reply.id, null); assert(Buffer.byteLength(wire) < 1024); assert.equal(beforeRecoveryReports, 0);
    return { rejectedBeforeExecution: true, beforeRecoveryReports, recoveryPassed: true, responseBytes: Buffer.byteLength(wire) + 1 };
  } finally {
    child.stdin.end(); const timer = setTimeout(() => child.kill(), 5000); const exit = await closed; clearTimeout(timer);
    const path = join(out, p.id + '-wire.jsonl'); writeFileSync(path, rows.join('\n') + '\n'); artifacts.push(path);
    const processPath = join(out, p.id + '-process.json'); writeFileSync(processPath, JSON.stringify({ pid: child.pid, exit, stderr })); artifacts.push(processPath);
    assert.equal(exit, 0); assert.equal(workspaceFingerprint(p.root), before);
  }
} }));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-wire', process.argv.includes('--baseline') ? 'BASELINE' : 'ACTUAL_PRE_DISPATCH_METADATA_ADMISSION', cases, [process.argv[1]!, contractPath, fixturePath, player, font, 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'node_modules/typescript/lib/typescript.js', 'package-lock.json', ...Object.keys(deps.metafile!.inputs), ...projects.flatMap(p => [p.requestPath, ...Object.keys(seed.sourceHashes).map(f => join(p.root, f)), join(p.root, testPath)])], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(observations, null, 2)); return [...artifacts, path]; });
