import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-output-terminal'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
const path = 'tests/output.test.json', data = { status: 'completed', diagnostics: [], text: '' };
data.text = 'x'.repeat(2097152 - Buffer.byteLength(JSON.stringify({ testRunId: 'test-run:' + '0'.repeat(24), path, result: data })));
const report = persistRuntimeTestReport(root, path, data), observer = resolve('scripts/engine/r17-stdout-observer-v2.mjs');
const eventsPath = join(out, 'writes.jsonl'), resultPath = join(out, 'process.json');
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-output-terminal', 'ACTUAL_UNREAD_PIPE_TERMINAL_RETIREMENT', [{ id: 'unread-pipe-exit-and-fresh-connection', async run() {
  const before = workspaceFingerprint(root), reportHash = hashFile(report.reportPath);
  const child = spawn(process.execPath, ['--import', pathToFileURL(observer).href, resolve('studio/server/engine-mcp-server.ts'), '--project', root], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, R17_STDOUT_OBSERVER: eventsPath, AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe') } });
  let stderr = '', fatalAt: number | undefined, killed = false;
  child.stderr.on('data', chunk => { stderr += chunk.toString(); if (fatalAt === undefined && stderr.includes('MCP_OUTPUT_BACKPRESSURE')) fatalAt = performance.now(); });
  child.stdin.on('error', () => {});
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
  const exited = new Promise<{ code: number | null; signal: string | null; at: number }>(resolve => child.once('exit', (code, signal) => resolve({ code, signal, at: performance.now() })));
  const deadline = setTimeout(() => { killed = true; child.kill(); }, 8000);
  try {
    child.stdout.pause();
    child.stdin.write(Array.from({ length: 8 }, (_, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name: 'test.result', arguments: { id: report.testRunId, section: 'all' } } }) + '\n').join(''));
    const exit = await exited; clearTimeout(deadline);
    // Only after the OS exit event may this test drain remaining partial output.
    const digest = createHash('sha256'); let bytes = 0;
    child.stdout.on('data', chunk => { bytes += chunk.length; digest.update(chunk); }); child.stdout.resume(); await closed;
    const diagnostics = stderr.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const observation = { pid: child.pid, ...exit, killed, diagnostics, fatalToExitMs: fatalAt === undefined ? null : exit.at - fatalAt, stdoutReadOnlyAfterExit: true, leftoverWireBytes: bytes, leftoverWireSha256: digest.digest('hex') };
    writeFileSync(resultPath, JSON.stringify(observation, null, 2));
    assert.equal(killed, false); assert.equal(exit.code, 1); assert.equal(exit.signal, null);
    assert.equal(diagnostics.length, 1); assert.equal(diagnostics[0].code, 'MCP_OUTPUT_BACKPRESSURE'); assert.equal(diagnostics[0].operationStatus, 'MAY_HAVE_COMPLETED'); assert.equal(diagnostics[0].retry, 'RECONCILE_FIRST');
    const fresh = nativeMcpClient(root);
    try { const value = await fresh.call('test.result', { id: report.testRunId, section: 'all' }); assert.deepEqual(value, JSON.parse(report.report)); } finally { await fresh.close(); }
    assert.equal(workspaceFingerprint(root), before); assert.equal(hashFile(report.reportPath), reportHash);
    return { exitCode: exit.code, harnessKilled: killed, stdoutReadOnlyAfterExit: true, freshReadExact: true, sourceWrites: 0, fatalToExitMs: observation.fatalToExitMs, cancellationPerformanceQualification: 'NOT_RUN' };
  } finally { clearTimeout(deadline); if (child.exitCode === null) child.kill(); }
} }], [process.argv[1]!, observer, 'docs/testing/R17-MCP-OUTPUT-FAILURE-PROFILE-v1.json', 'docs/design/R17-MCP-OUTPUT-CONTRACT-v1.json', fixturePath, report.reportPath, ...Object.keys(deps.metafile!.inputs), ...Object.keys(seed.sourceHashes).map(p => join(root, p))], () => [eventsPath, resultPath]);
