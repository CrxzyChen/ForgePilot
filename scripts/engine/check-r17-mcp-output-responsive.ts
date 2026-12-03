import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
type Reply = { id: number; result: { isError: boolean; content: Array<{ text: string }>; structuredContent: unknown } };

const profile = 'docs/testing/R17-MCP-OUTPUT-BASELINE-v2.json', fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-output-responsive'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
const path = 'tests/output.test.json', data = { status: 'completed', diagnostics: [], text: '' };
data.text = 'x'.repeat(2097152 - Buffer.byteLength(JSON.stringify({ testRunId: 'test-run:' + '0'.repeat(24), path, result: data })));
const report = persistRuntimeTestReport(root, path, data), observer = resolve('scripts/engine/r17-stdout-observer-v2.mjs');
assert.equal(Buffer.byteLength(report.report), 2097152);
const eventsPath = join(out, 'writes.jsonl'), wirePath = join(out, 'wire.jsonl'), processPath = join(out, 'process.json');
const readEvents = () => existsSync(eventsPath) ? readFileSync(eventsPath, 'utf8').trim().split(/\r?\n/).filter(Boolean).flatMap(line => { try { return [JSON.parse(line) as { event: string; id?: number; bytes?: number; callElapsedMs?: number }]; } catch { return []; } }) : [];
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-output-responsive', process.argv.includes('--baseline') ? 'BASELINE' : 'ACTUAL_BLOCKED_READER_RESPONSIVENESS', [{ id: 'ping-output-submitted-while-reader-stalled', async run() {
  const before = workspaceFingerprint(root), reportHash = hashFile(report.reportPath);
  const child = spawn(process.execPath, ['--import', pathToFileURL(observer).href, resolve('studio/server/engine-mcp-server.ts'), '--project', root], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, R17_STDOUT_OBSERVER: eventsPath, AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe') } });
  const wire = createWriteStream(wirePath); child.stdout.pipe(wire);
  const lines = createInterface({ input: child.stdout }); let stderr = '', killed = false;
  child.stderr.on('data', b => { stderr = (stderr + b.toString()).slice(-65536); });
  const pending = new Map<number, { resolve: (reply: Reply) => void; reject: (error: Error) => void }>();
  lines.on('line', line => { const reply = JSON.parse(line), waiter = pending.get(reply.id); pending.delete(reply.id); waiter?.resolve(reply); });
  const closed = new Promise<number | null>(resolve => child.once('close', code => { for (const p of pending.values()) p.reject(Error('MCP exited ' + code)); resolve(code); }));
  const deadline = setTimeout(() => { killed = true; child.kill(); }, 15000);
  const call = (id: number, method: string, params?: unknown) => {
    const reply = new Promise<Reply>((resolve, reject) => pending.set(id, { resolve, reject }));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); return reply;
  };
  try {
    assert.deepEqual((await call(1, 'ping')).result, {});
    lines.pause(); child.stdout.pause();
    const large = call(2, 'tools/call', { name: 'test.result', arguments: { id: report.testRunId, section: 'all' } });
    const observationDeadline = Date.now() + 5000;
    while (!readEvents().some(e => e.event === 'submit' && e.id === 2)) { assert(Date.now() < observationDeadline, 'Report write was not observed'); await new Promise(resolve => setTimeout(resolve, 10)); }
    const ping = call(3, 'ping');
    await new Promise(resolve => setTimeout(resolve, 500));
    const beforeDrain = readEvents(), pingSubmittedWhileBlocked = beforeDrain.some(e => e.event === 'submit' && e.id === 3);
    lines.resume(); child.stdout.resume();
    const [largeReply, pingReply] = await Promise.all([large, ping]);
    assert.equal(largeReply.result.isError, false); assert.equal(largeReply.result.content[0].text, report.report); assert.deepEqual(largeReply.result.structuredContent, JSON.parse(report.report)); assert.deepEqual(pingReply.result, {});
    child.stdin.end(); const exit = await closed; await new Promise<void>(resolve => wire.end(resolve));
    const events = readEvents();
    writeFileSync(processPath, JSON.stringify({ pid: child.pid, exit, killed, stderr, pingSubmittedWhileBlocked, beforeDrain, reportWriteElapsedMs: events.find(e => e.event === 'return' && e.id === 2)?.callElapsedMs, repliesAfterDrain: 2, sourceUnchanged: workspaceFingerprint(root) === before, reportUnchanged: hashFile(report.reportPath) === reportHash }, null, 2));
    assert.equal(exit, 0); assert.equal(killed, false); assert.equal(workspaceFingerprint(root), before); assert.equal(hashFile(report.reportPath), reportHash);
    assert.equal(pingSubmittedWhileBlocked, true, 'Actual ping output was not submitted while report output was blocked');
    return { pingSubmittedWhileBlocked, repliesAfterDrain: 2, dataBytes: 2097152, sourceWrites: 0 };
  } finally { clearTimeout(deadline); if (child.exitCode === null) { child.kill(); await closed; } }
} }], [process.argv[1]!, observer, profile, fixturePath, report.reportPath, 'package-lock.json', ...Object.keys(deps.metafile!.inputs), ...Object.keys(seed.sourceHashes).map(p => join(root, p))], () => [eventsPath, wirePath, processPath]);
