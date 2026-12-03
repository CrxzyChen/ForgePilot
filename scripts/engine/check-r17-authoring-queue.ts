import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ version: string; presets: Array<{ root: string; preset: string; sourceHashes: Record<string, string> }> }>(fixturePath);
assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
const base = resolve('artifacts/engine-functional/r17-authoring-queue'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
const { workspaceFingerprint } = await import('../../studio/workspace/workspace-fingerprint.ts');
const { TASK_BUDGET } = await import('../../studio/tasks/admission.ts');
const { build } = await import('esbuild');
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe') });
const proposal = { summary: 'R17 bounded ordinary proposal queue', operations: [{ command: 'scene.component.update', input: { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 5, y: 6 } } } }] };
const before = workspaceFingerprint(root);
const observations: unknown[] = [];
const preactorPath = join(out, 'preactor.json');
writeFileSync(preactorPath, JSON.stringify({ actorsStarted: 0, fixture: fixturePath, fixtureSha256: hashFile(fixturePath), proposal, requests: 19, budget: TASK_BUDGET, cancelBudgetMs: 2000, sourceFingerprint: before, childRss: 'NOT_RUN', internalQueueDepth: 'NOT_RUN', formalAdmission: false }, null, 2));
let cancelMs: number | undefined;
try {
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-authoring-queue', 'ACTUAL_SHARED_SERVICE_ADMISSION_CANCEL_AND_SOURCE_ISOLATION_NOT_FULL_QUALIFICATION', [
    { id: 'real-2-running-16-waiting-overload-and-confirmed-cancel', async run() {
      assert.equal(TASK_BUDGET.concurrency, 2); assert.equal(TASK_BUDGET.waiting, 16);
      const warm = await registry.prepareChangeSetProposal(proposal); assert.equal(warm.status, 'awaitingApproval');
      const controllers = Array.from({ length: 19 }, () => new AbortController());
      let cancelAt: number | undefined, timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const pending = controllers.map((controller, index) => registry.prepareChangeSetProposal(proposal, { signal: controller.signal }).then(
          result => ({ index, status: 'SUCCESS', proposalStatus: result.status }),
          (reason: unknown) => {
            const error = reason as Error & { code?: string };
            if (error.code === 'TASK_BUSY' && cancelAt === undefined) { cancelAt = performance.now(); for (const c of controllers) c.abort(); }
            return { index, status: 'ERROR', code: error.code, message: error.message };
          },
        ));
        const bounded = new Promise<never>((_, reject) => { timer = setTimeout(() => { for (const c of controllers) c.abort(); reject(Error('QUEUE_OBSERVATION_DEADLINE')); }, 15000); });
        const results = await Promise.race([Promise.all(pending), bounded]);
        assert.notEqual(cancelAt, undefined, 'No actual TASK_BUSY overload was observed');
        cancelMs = performance.now() - cancelAt!;
        observations.push({ kind: 'queue-and-confirmed-cancel', results, cancelToClosedMs: cancelMs, budgetMs: 2000 });
        assert.equal(results.filter(r => 'code' in r && r.code === 'TASK_BUSY').length, 1);
        assert.equal(results.filter(r => 'code' in r && r.code === 'CHANGESET_PREVIEW_CANCELLED').length, 18);
        assert(cancelMs <= 2000, `cancelToClosed=${cancelMs}ms > 2000ms`);
        assert.equal(workspaceFingerprint(root), before);
        const changes = join(root, '.aigame/local/changes'); assert(!existsSync(changes) || readdirSync(changes).length === 0);
        return { submitted: 19, overloaded: 1, cancelled: 18, cancelToConfirmedClosedMs: cancelMs, sourceWrites: 0, persistedProposals: 0, internalQueueDepth: 'NOT_RUN', childRss: 'NOT_RUN' };
      } finally { clearTimeout(timer); for (const c of controllers) c.abort(); }
    } },
    { id: 'later-fresh-proposal-and-preabort-retain-source-isolation', async run() {
      const fresh = await registry.prepareChangeSetProposal(proposal); assert.equal(fresh.status, 'awaitingApproval');
      const preabort = new AbortController(); preabort.abort();
      await assert.rejects(() => registry.prepareChangeSetProposal(proposal, { signal: preabort.signal }), { code: 'CHANGESET_PREVIEW_CANCELLED' });
      assert.equal(workspaceFingerprint(root), before);
      for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(root, path)), hash);
      observations.push({ kind: 'fresh-and-preabort', status: fresh.status, sourceUnchanged: true });
      return { freshAwaitingApproval: true, preabortRejected: true, sourceWrites: 0 };
    } },
  ], [process.argv[1]!, fixturePath, preactorPath, 'docs/design/R17-AUTHORING-QUEUE-CONTRACT-v1.json', 'docs/design/R17-AUTHORING-CONTRACT-v1.json', ...Object.keys(deps.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(name => resolve('target/debug', name))], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ observations, qualification: 'NOT_RUN', childRss: 'NOT_RUN', internalQueueDepth: 'NOT_RUN' }, null, 2)); return [path]; });
} finally { registry.dispose(); }
