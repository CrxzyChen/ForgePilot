import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { cpSync, createWriteStream, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { persistRuntimeTestReport } from '../../studio/workspace/runtime-test-reports.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contractPath = 'docs/design/R17-MCP-OUTPUT-CONTRACT-v1.json';
const contract = readJson<{ cases: string[]; limits: { pendingEncodedBytes: number; pendingFrames: number } }>(contractPath);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-output-v2'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), observer = resolve('scripts/engine/r17-stdout-observer-v2.mjs');
const fixtures = contract.cases.map(id => {
  const root = join(out, id); cpSync(seed.root, root, { recursive: true });
  const path = 'tests/output.test.json', data = { status: 'completed', diagnostics: [], text: '' };
  data.text = 'x'.repeat(2097152 - Buffer.byteLength(JSON.stringify({ testRunId: 'test-run:' + '0'.repeat(24), path, result: data })));
  const report = persistRuntimeTestReport(root, path, data); assert.equal(Buffer.byteLength(report.report), 2097152);
  return { id, root, ...report };
});
const artifacts: string[] = [];
const cases = fixtures.map(f => ({ id: f.id, async run() {
  const before = workspaceFingerprint(f.root), reportHash = hashFile(f.reportPath);
  const eventsPath = join(out, f.id + '-writes.jsonl'), wirePath = join(out, f.id + '-wire.bin'), stderrPath = join(out, f.id + '-stderr.txt');
  artifacts.push(eventsPath, wirePath, stderrPath);
  const child = spawn(process.execPath, ['--import', pathToFileURL(observer).href, resolve('studio/server/engine-mcp-server.ts'), '--project', f.root], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, R17_STDOUT_OBSERVER: eventsPath, AIGAME_STUDIO_THREAD_BINDING: '', AIGAME_STUDIO_ASSET_BROKER_URL: '', AIGAME_STUDIO_ASSET_BROKER_TOKEN: '', AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe') } });
  const wire = createWriteStream(wirePath), stderr = createWriteStream(stderrPath);
  child.stderr.pipe(stderr); child.stdin.on('error', () => {});
  const closed = new Promise<number | null>(resolve => child.once('close', resolve));
  const deadline = setTimeout(() => child.kill(), 20000);
  let completeReplies = 0, forced = false;
  const force = setTimeout(() => { forced = true; }, 20000);
  const request = (id: number) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'test.result', arguments: { id: f.testRunId, section: 'all' } } }) + '\n';
  try {
    if (f.id === 'stalled-reader-burst') {
      child.stdout.pause(); child.stdin.write(Array.from({ length: 8 }, (_, i) => request(i + 1)).join(''));
      await new Promise(resolve => setTimeout(resolve, 1000));
      child.stdout.pipe(wire); child.stdin.end();
    } else {
      child.stdout.pipe(wire); const lines = createInterface({ input: child.stdout });
      const waiters: Array<(line: string) => void> = []; lines.on('line', line => waiters.shift()?.(line));
      for (let id = 1; id <= 8; id++) {
        const received = new Promise<string>(resolve => waiters.push(resolve)); child.stdin.write(request(id));
        const reply = JSON.parse(await received); assert.equal(reply.id, id); assert.equal(reply.result.isError, false); assert.equal(reply.result.content[0].text, f.report); assert.deepEqual(reply.result.structuredContent, JSON.parse(f.report)); completeReplies++;
      }
      child.stdin.end();
    }
    const exit = await closed;
    await Promise.all([new Promise<void>(resolve => wire.end(resolve)), new Promise<void>(resolve => stderr.end(resolve))]);
    const events = readFileSync(eventsPath, 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
    let pendingBytes = 0, pendingFrames = 0; const active = new Map<number, number>();
    for (const event of events) {
      if (event.event === 'submit') { active.set(event.id, event.bytes); pendingBytes += event.bytes; pendingFrames++; }
      if (event.event === 'callback') { assert(active.has(event.id)); pendingBytes -= active.get(event.id)!; pendingFrames--; active.delete(event.id); }
      event.pendingBytes = pendingBytes; event.pendingFrames = pendingFrames;
    }
    const submissions = events.filter(e => e.event === 'submit'), peak = Math.max(...submissions.map(e => e.pendingBytes));
    const stderrText = readFileSync(stderrPath, 'utf8');
    assert.equal(forced, false); assert.equal(workspaceFingerprint(f.root), before); assert.equal(hashFile(f.reportPath), reportHash);
    if (f.id === 'stalled-reader-burst') {
      assert(peak <= contract.limits.pendingEncodedBytes, `Actual pending stdout bytes: ${peak}`);
      assert(submissions.length < 8); assert.equal(exit, 1); assert.match(stderrText, /MCP_OUTPUT_BACKPRESSURE/);
    } else { assert.equal(exit, 0); assert.equal(completeReplies, 8); assert.equal(submissions.length, 8); }
    return { exit, actualWrites: submissions.length, peakPendingEncodedBytes: peak, peakPendingFrames: Math.max(...submissions.map(e => e.pendingFrames)), writeReturnedFalse: events.filter(e => e.event === 'return' && e.returned === false).length, completeReplies, sourceWrites: 0, testExecution: 'NOT_RUN_STORED_REPORT_ONLY' };
  } finally { clearTimeout(deadline); clearTimeout(force); if (child.exitCode === null) { child.kill(); await closed; } }
} }));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-output-v2', process.argv.includes('--baseline') ? 'BASELINE' : 'ACTUAL_STDOUT_SLOW_CONSUMER_CAPACITY', cases, [process.argv[1]!, contractPath, 'docs/testing/R17-MCP-OUTPUT-BASELINE-v2.json', fixturePath, observer, 'package-lock.json', ...Object.keys(deps.metafile!.inputs), ...fixtures.flatMap(f => [f.reportPath, ...Object.keys(seed.sourceHashes).map(p => join(f.root, p))])], () => artifacts);
