import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contractPath = 'docs/design/R17-TEST-RUN-RETURN-CONTRACT-v1.json';
const contract = readJson<{ cases: string[]; maxReturnedBytes: number }>(contractPath);
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson<{ presets: { preset: string; root: string; sourceHashes: Record<string, string> }[] }>(fixturePath).presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-test-run-return');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const player = resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const testPath = 'tests/return.test.json';
const recipe = { version: 'native-project-test/1', seed: 1701, ticks: 1, inputs: [], assertions: [{ id: 'assert:root', tick: 1, target: { objectId: 'fixture:root' }, operator: 'exists' }] };
const projects = contract.cases.map((id, index) => {
  const root = join(out, id); cpSync(seed.root, root, { recursive: true });
  mkdirSync(join(root, 'tests'), { recursive: true });
  writeFileSync(join(root, testPath), JSON.stringify(recipe));
  if (index) writeFileSync(join(root, 'scripts/neutral.ts'), `import {defineSystem} from '@aigame/sdk';\nexport const update=defineSystem({onFixedUpdate(){throw Error(${index === 1 ? "'SMALL_TEST_FAILURE'" : "'X'.repeat(3*1024*1024)"});}});\n`);
  return { root, id, index };
});
const artifacts: string[] = [];
const observations: unknown[] = [];
type Reply = { passed: boolean; status: string; diagnostics: { code: string; message: string; severity: string }[]; diagnosticsStatus?: string; diagnosticsCount?: number; testRunId: string; reportSha256: string; path: string; detailTool: { name: string; arguments: { id: string } } };
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
const cases = projects.map(p => ({ id: p.id, async run() {
  const before = workspaceFingerprint(p.root);
  const script = join(p.root, 'scripts/neutral.ts'), original = readFileSync(script);
  const client = nativeMcpClient(p.root, undefined, process.execPath, { command: process.execPath, args: [resolve('studio/server/engine-mcp-server.ts'), '--project', p.root], env: { AIGAME_STUDIO_GAME_RUNTIME: player, AIGAME_STUDIO_UI_FONT: font } });
  try {
    const reply = await client.call<Reply>('test.run', { path: testPath }, p.index !== 0);
    const path = join(out, p.id + '-reply.json'); writeFileSync(path, JSON.stringify(reply)); artifacts.push(path);
    const reportPath = join(p.root, '.aigame/local/test-results', reply.testRunId.replace(':', '_') + '.json');
    const report = readJson<{ testRunId: string; path: string; result: { status: string; diagnostics: Reply['diagnostics']; assertions: { status: string }[]; tick: number } }>(reportPath);
    artifacts.push(reportPath);
    assert.equal(reply.reportSha256, createHash('sha256').update(readFileSync(reportPath)).digest('hex'));
    assert.equal(reply.path, testPath); assert.equal(report.testRunId, reply.testRunId);
    assert.equal(reply.detailTool.name, 'test.result'); assert.equal(reply.detailTool.arguments.id, reply.testRunId);
    assert.equal(workspaceFingerprint(p.root), before);
    observations.push({ id: p.id, replyBytes: bytes(reply), diagnosticsCount: report.result.diagnostics.length, diagnosticMessageBytes: report.result.diagnostics.map(d => Buffer.byteLength(d.message)), reportPath, reportSha256: hashFile(reportPath), nativeTick: report.result.tick });
    assert.equal(reply.passed, p.index === 0); assert.equal(reply.status, p.index === 0 ? 'completed' : 'failed');
    if (p.index === 0) { assert.deepEqual(reply.diagnostics, []); assert.equal(report.result.assertions[0]!.status, 'passed'); }
    else { assert.equal(report.result.diagnostics[0]!.code, 'SDK_SYSTEM_FAILED'); assert.equal(report.result.diagnostics[0]!.message, p.index === 1 ? 'SMALL_TEST_FAILURE' : 'X'.repeat(3 * 1024 * 1024)); }
    // Record and exercise detail/recovery even in the failing budget baseline.
    if (p.index === 2) {
      const summary = await client.call<{ view: string; result: { status: string } }>('test.result', { id: reply.testRunId, section: 'summary' });
      assert.equal(summary.view, 'summary'); assert.equal(summary.result.status, 'failed'); assert(bytes(summary) <= contract.maxReturnedBytes);
      const rejected = await client.call<{ code: string }>('test.result', { id: reply.testRunId, section: 'diagnostics', limit: 1 }, true);
      assert.equal(rejected.code, 'TEST_RESULT_ITEM_LIMIT');
      writeFileSync(script, readFileSync(join(seed.root, 'scripts/neutral.ts')));
      const recovery = await client.call<Reply>('test.run', { path: testPath }); assert.equal(recovery.passed, true); assert.equal(recovery.status, 'completed');
      writeFileSync(script, original);
      const detail = join(out, 'detail-and-recovery.json'); writeFileSync(detail, JSON.stringify({ summary, rejected, recovery })); artifacts.push(detail);
      assert.equal(hashFile(reportPath), reply.reportSha256);
    }
    assert(bytes(reply) <= contract.maxReturnedBytes, `actual test.run reply: ${bytes(reply)} bytes`);
    if (p.index === 2) { assert.deepEqual(reply.diagnostics, []); assert.equal(reply.diagnosticsStatus, 'OMITTED_OVER_BUDGET'); assert.equal(reply.diagnosticsCount, report.result.diagnostics.length); }
    else { assert.deepEqual(reply.diagnostics, report.result.diagnostics); assert.equal(reply.diagnosticsStatus, undefined); }
    return { replyBytes: bytes(reply), passed: reply.passed, diagnosticsCount: report.result.diagnostics.length, durableReportPreserved: true, actualNativeExecution: true, recoveryRuns: p.index === 2 ? 1 : 0 };
  } finally { writeFileSync(script, original); assert.equal(workspaceFingerprint(p.root), before); await client.close(); }
} }));
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-test-run-return', process.argv.includes('--baseline') ? 'BASELINE' : 'ACTUAL_NATIVE_TEST_RUN_RETURN', cases,
  [process.argv[1]!, contractPath, fixturePath, player, font, 'target/debug/game-runtime.exe', 'target/debug/kernelctl.exe', 'node_modules/typescript/lib/typescript.js', 'package-lock.json', ...Object.keys(createRequire(import.meta.url).cache).filter(p => p.includes('node_modules')), ...Object.keys(deps.metafile!.inputs), ...projects.flatMap(p => [...Object.keys(seed.sourceHashes), testPath].map(f => join(p.root, f)))],
  () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(observations, null, 2)); return [...artifacts, path]; });
