import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath);
const seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
const base = resolve('artifacts/engine-functional/r17-authoring-working-cancel'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const { startChangeSetPreview } = await import('../../studio/workspace/changesets/preview-task.ts');
const { build } = await import('esbuild');
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const before = workspaceFingerprint(root), rows: unknown[] = [];
const proposal = { summary: 'R17 cancellation after actual building progress', operations: [{ command: 'scene.component.update', input: { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 7, y: 8 } } } }] };
const input = () => ({ kind: 'changeset-preview' as const, requestId: randomUUID(), projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'), proposal });
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, trigger: 'actual building progress through shared task transport', cancelBudgetMs: 2000, seed: 1701, fixture: fixturePath, fixtureSha256: hashFile(fixturePath), sourceFingerprint: before, sourceWrites: 0, qualification: 'NOT_RUN' }, null, 2));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-authoring-working-cancel', 'ACTUAL_BUILDING_PROGRESS_CANCEL_CLOSE_AND_FRESH_PREVIEW_NOT_FULL_QUALIFICATION', [
  { id: 'cancel-at-actual-building-progress-awaits-confirmed-close', async run() {
    let building!: () => void;
    const started = new Promise<void>(resolveStarted => { building = resolveStarted; });
    const signal = new AbortController();
    const task = startChangeSetPreview(input(), { signal: signal.signal, onProgress(phase) { if (phase === 'building') building(); } });
    const result = task.result.then(value => ({ status: 'SUCCESS', value }), (error: unknown) => ({ status: 'ERROR', error: error as Error & { code?: string } }));
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([started, result.then(() => { throw Error('PREVIEW_FINISHED_WITHOUT_OBSERVED_BUILDING'); }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('BUILDING_PROGRESS_DEADLINE')), 10000); })]);
      const cancelledAt = performance.now(); signal.abort();
      const outcome = await result; await task.closed;
      const cancelToClosedMs = performance.now() - cancelledAt;
      rows.push({ kind: 'working-cancel', trigger: 'actual building progress', outcome: outcome.status, code: 'error' in outcome ? outcome.error.code : null, cancelToClosedMs, budgetMs: 2000 });
      assert.equal(outcome.status, 'ERROR'); assert('error' in outcome); assert.equal(outcome.error.code, 'CHANGESET_PREVIEW_CANCELLED');
      assert(cancelToClosedMs <= 2000, `${cancelToClosedMs}ms > 2000ms`);
      assert.equal(workspaceFingerprint(root), before);
      return { buildingObserved: true, cancelToConfirmedClosedMs: cancelToClosedMs, budgetMs: 2000, sourceWrites: 0, rejected: true, windowGpuAndChildRss: 'NOT_RUN' };
    } finally { clearTimeout(timer); signal.abort(); await result; await task.closed; }
  } },
  { id: 'fresh-real-proposal-after-working-cancel', async run() {
    const task = startChangeSetPreview(input());
    const reply = await task.result; await task.closed;
    assert.equal(reply.proposal.status, 'awaitingApproval'); assert(reply.proposal.files.length > 0);
    assert.equal(workspaceFingerprint(root), before);
    for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(root, path)), hash);
    rows.push({ kind: 'fresh', status: reply.proposal.status, sourceUnchanged: true });
    return { freshProposal: true, sourceWrites: 0 };
  } },
], [process.argv[1]!, fixturePath, preactor, 'docs/design/R17-AUTHORING-CONTRACT-v1.json', ...Object.keys(deps.metafile!.inputs), ...['kernelctl.exe', 'ai-game-player.exe', 'game-runtime.exe', 'studio-compute-guard.exe'].map(n => resolve('target/debug', n))], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ rows, qualification: 'NOT_RUN' }, null, 2)); return [path]; });
