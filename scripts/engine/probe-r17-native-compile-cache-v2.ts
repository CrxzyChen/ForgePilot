import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { r17Operations } from './r17-authoring-fixture-v5.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import type { R17Fixture } from './r17-evidence-inputs.ts';
import type { StudioChangeSet } from '../../studio/contracts/commands/changesets.ts';

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<R17Fixture>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
for (const seed of fixture.presets) for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const contract = 'docs/design/R17-NATIVE-COMPILE-CACHE-PROBE-v1.json', worker = resolve('studio/workspace/changesets/preview-worker.ts');
const base = resolve('artifacts/engine-functional/r17-native-compile-cache-probe'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const preloader = join(out, 'cache-observer.mjs');
writeFileSync(preloader, "import {getCompileCacheDir} from 'node:module'; process.send?.({type:'diagnostic-cache',directory:getCompileCacheDir()??null});\n");
const deps = await build({ entryPoints: [process.argv[1]!, worker], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const projects = fixture.presets.map(seed => {
  const root = join(out, seed.preset, 'project'), scratch = join(out, seed.preset, 'scratch'), cache = join(out, seed.preset, 'cache');
  cpSync(seed.root, root, { recursive: true }); mkdirSync(scratch); mkdirSync(cache);
  return { preset: seed.preset, root, scratch, cache, fingerprint: workspaceFingerprint(root), operation: r17Operations(root, seed.preset, 0)[0]! };
});
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, worker, contract, fixture: fixturePath, freshWorkers: 30, warmPerModePerPreset: 4, noProductionEdits: true, originalP95BudgetChanged: false, currentFailure: readJson<{ currentFailure: string }>(contract).currentFailure, qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
const outputs: string[] = [preactor, preloader];
type Reply = { type: string; directory?: string | null; phase?: string; result?: { kind: string; requestId: string; proposal: StudioChangeSet }; projectError?: unknown };
function inventory(root: string) {
  let entries = 0, bytes = 0;
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      assert(++entries <= 4096, 'Diagnostic cache entry observation limit'); assert(!entry.isSymbolicLink(), 'Diagnostic cache link');
      const p = join(dir, entry.name);
      if (entry.isDirectory()) walk(p); else { assert(entry.isFile()); bytes += statSync(p).size; files.push(p); }
    }
  };
  walk(root); assert(bytes <= 128 * 1024 * 1024, 'Diagnostic observed cache exceeds 128 MiB'); return { entries, bytes, files };
}
const cases: EngineCase[] = projects.map(p => ({ id: `${p.preset}/actual-source-worker-interleaved-native-compile-cache-probe`, async run() {
  const samples: Array<{ mode: string; phase: string; timeline: Array<{ phase: string; ms: number }>; cache: { entries: number; bytes: number }; proposalParity: boolean }> = [];
  let expected: string | undefined;
  const actor = async (mode: 'disabled' | 'enabled', phase: string, index: number) => {
    const start = performance.now(), timeline: Array<{ phase: string; ms: number }> = [], messages: Reply[] = [];
    const child = spawn(process.execPath, ['--max-old-space-size=512', '--import', pathToFileURL(preloader).href, worker], { windowsHide: true, serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1', NODE_COMPILE_CACHE: p.cache, ...(mode === 'disabled' ? { NODE_DISABLE_COMPILE_CACHE: '1' } : {}) } });
    let stderr = ''; child.stderr!.on('data', bytes => { stderr += bytes; if (stderr.length > 16384) child.kill(); });
    child.on('message', message => { if (!message || typeof message !== 'object' || !('type' in message) || typeof message.type !== 'string') { child.kill(); return; } const reply = message as Reply; messages.push(reply); timeline.push({ phase: reply.type === 'progress' ? reply.phase! : reply.type, ms: performance.now() - start }); });
    const done = new Promise<void>((ok, fail) => { child.once('error', fail); child.once('close', code => { timeline.push({ phase: 'closed', ms: performance.now() - start }); if (code === 0) ok(); else fail(Error(`${code}: ${stderr}`)); }); });
    const requestId = `native-cache-${p.preset}-${index}`;
    child.send({ kind: 'changeset-preview', projectRoot: p.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'), requestId, previewDirectory: p.scratch, proposal: { summary: 'R17 native compile cache diagnostic', operations: [p.operation] } });
    const timer = setTimeout(() => child.kill(), 30000); try { await done; } finally { clearTimeout(timer); }
    const info = messages.find(m => m.type === 'diagnostic-cache'); assert(info);
    if (mode === 'disabled') assert.equal(info.directory, null);
    else { assert(info.directory); const inside = relative(p.cache, info.directory); assert(!inside.startsWith('..') && !isAbsolute(inside)); }
    const result = messages.find(m => m.type === 'result')?.result; assert(result, JSON.stringify(messages)); assert.equal(result.kind, 'changeset-preview'); assert.equal(result.requestId, requestId);
    const proposal = result.proposal; assert.equal(proposal.status, 'awaitingApproval'); assert.equal(proposal.approval, null); assert.equal(proposal.operations.length, 1); assert(proposal.files.length > 0);
    const semantics = JSON.stringify({ operations: proposal.operations.map(({ id: _id, ...value }) => value), files: proposal.files, status: proposal.status, approval: proposal.approval, baseFingerprint: proposal.baseFingerprint });
    expected ??= semantics; assert.equal(semantics, expected); assert.equal(workspaceFingerprint(p.root), p.fingerprint); assert.deepEqual(readdirSync(p.scratch), []);
    const cache = inventory(p.cache);
    const sample = { mode, phase, timeline, cache: { entries: cache.entries, bytes: cache.bytes }, proposalParity: true };
    const path = join(out, p.preset, `actor-${index}.json`); writeFileSync(path, JSON.stringify({ ...sample, cacheDirectory: info.directory, stderr, messages, naturalExitZero: true, sourceWrites: 0, scratchCleaned: true, qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); outputs.push(path); samples.push(sample);
  };
  await actor('disabled', 'primer', 0); await actor('enabled', 'cold-cache-primer', 1);
  for (let pair = 0; pair < 4; pair++) for (const mode of (pair % 2 === 0 ? ['disabled', 'enabled'] : ['enabled', 'disabled']) as Array<'disabled' | 'enabled'>) await actor(mode, 'warm-probe', samples.length);
  const metrics = ['disabled', 'enabled'].map(mode => {
    const selected = samples.filter(s => s.mode === mode && s.phase === 'warm-probe'); assert.equal(selected.length, 4);
    return { mode, samples: 4, phases: ['building', 'result', 'closed'].map(phase => { const values = selected.map(s => s.timeline.find(t => t.phase === phase)!.ms); const sorted = [...values].sort((a, b) => a - b); return { phase, values, medianMs: (sorted[1]! + sorted[2]!) / 2 }; }) };
  });
  const cache = inventory(p.cache); assert(cache.files.length > 0); outputs.push(...cache.files);
  const report = join(out, p.preset, 'report.json'); writeFileSync(report, JSON.stringify({ identity: 'r17-native-compile-cache-probe-observation/1', preset: p.preset, samples, metrics, cache: { entries: cache.entries, bytes: cache.bytes, files: cache.files.length }, productEdits: 0, originalWholeWorkloadP95: 'NOT_RUN', rootCause: 'NOT_ESTABLISHED', qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); outputs.push(report);
  return { report, metrics, freshWorkers: 10, exactProposalParity: true, sourceWrites: 0, cache: { entries: cache.entries, bytes: cache.bytes, files: cache.files.length }, originalP95: 'NOT_RUN' };
} }));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-native-compile-cache-probe', 'ACTUAL_SOURCE_WORKER_DIAGNOSTIC_ONLY_NO_PRODUCTION_CACHE_OR_FULL_P95_QUALIFICATION', cases, [process.argv[1]!, worker, fixturePath, contract, preactor, preloader, 'docs/design/R17-NATIVE-CACHE-PROBE-CHECKER-CORRECTION-v1.json', 'package-lock.json', process.execPath, 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', ...Object.keys(deps.metafile!.inputs), ...fixture.presets.flatMap(seed => Object.keys(seed.sourceHashes).map(p => join(seed.root, p))), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe'].map(n => resolve('target/debug', n))], () => outputs);
