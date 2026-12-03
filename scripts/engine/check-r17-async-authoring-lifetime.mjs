import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mock } from 'node:test';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { startChangeSetPreview } from '../../studio/workspace/changesets/preview-task.ts';
import { WORKSPACE_FINGERPRINT_EXCLUDED } from '../../studio/workspace/workspace-fingerprint.ts';
import { previewScratchNames } from '../r9/scratch-inventory.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-ASYNC-AUTHORING-LIFETIME-v1.json', profile = readJson(profilePath), fixture = readJson(profile.fixture);
const base = resolve('artifacts/engine-functional/r17-async-authoring-lifetime'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts = [];
process.env.TMP = process.env.TEMP = process.env.TMPDIR = join(out, 'temp'); mkdirSync(process.env.TMP);
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const put = (name, value) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const source = root => {
  const values = {}; const walk = dir => { for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name)) continue;
    const p = join(dir, e.name); if (e.isDirectory()) walk(p); else values[relative(root, p).replaceAll('\\', '/')] = hashFile(p);
  } }; walk(root); return values;
};
const audit = root => existsSync(join(root, '.aigame/audit.jsonl')) ? readFileSync(join(root, '.aigame/audit.jsonl'), 'utf8') : '';
const scratch = () => previewScratchNames(tmpdir());
const open = (seed, name) => {
  const root = join(out, seed.preset, name); mkdirSync(root, { recursive: true });
  for (const [path, hash] of Object.entries(seed.sourceHashes)) { assert.equal(hashFile(join(seed.root, path)), hash); mkdirSync(dirname(join(root, path)), { recursive: true }); copyFileSync(join(seed.root, path), join(root, path)); }
  const options = { projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') }, registry = new StudioCommandRegistry(options);
  return { root, registry, changes: new StudioChangeSetService({ ...options, registry }) };
};
const deps = await build({ entryPoints: [process.argv[1], 'studio/workspace/compute-service-host.ts', 'studio/workspace/changesets/preview-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, outdir: join(out, 'unused'), logLevel: 'silent' });
const cases = fixture.presets.flatMap(seed => ['cancel-building', 'stale-real-result', 'closed-real-result'].map(mode => ({ id: `P89-01/${seed.preset}/${mode}`, async run() {
  const s = open(seed, mode), next = mode === 'closed-real-result' ? open(seed, mode + '-new') : null;
  const operation = fixture.inputs.find(p => p.preset === seed.preset).cycles[0].operations[7];
  const proposal = { summary: 'R17 real asynchronous lifetime', operations: [operation] };
  const before = source(s.root), nextBefore = next ? source(next.root) : null, scratchBefore = scratch();
  const raw = { preset: seed.preset, mode, root: s.root, nextRoot: next?.root, before, nextBefore, operation, scratchBefore, qualification: 'NOT_RUN', formalAdmission: false };
  try {
    if (mode === 'cancel-building') {
      const controller = new AbortController(); raw.progress = [];
      const task = startChangeSetPreview({ kind: 'changeset-preview', requestId: seed.preset + '-cancel-building', projectRoot: s.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), inspectorExecutable: resolve('target/debug/ai-game-player.exe'), proposal }, {
        signal: controller.signal,
        onProgress(phase) { raw.progress.push(phase); if (phase === 'building') controller.abort(); },
      });
      await assert.rejects(task.result, e => { raw.rejection = { code: e.code, name: e.name, message: e.message }; return e.code === 'CHANGESET_PREVIEW_CANCELLED'; });
      await task.closed; raw.closedConfirmed = true; assert(raw.progress.includes('building'));
      assert.deepEqual(source(s.root), before);
    } else {
      const original = s.registry.prepareChangeSetProposal.bind(s.registry);
      const forwarding = mock.method(s.registry, 'prepareChangeSetProposal', async (...args) => {
        const candidate = await original(...args); raw.realCandidate = candidate; raw.realWorkerCompleted = true;
        if (mode === 'stale-real-result') s.registry.execute(operation.command, { ...operation.input, data: { volume: 0.625 } });
        else s.registry.dispose();
        raw.afterBoundaryAction = source(s.root); return candidate;
      });
      try {
        await assert.rejects(s.changes.propose(proposal), e => { raw.rejection = { code: e.code ?? null, name: e.name, message: e.message }; return mode === 'stale-real-result' ? e.code === 'CHANGESET_BASE_CHANGED' : e.name === 'AbortError'; });
      } finally { forwarding.mock.restore(); }
      assert.equal(raw.realWorkerCompleted, true);
      assert.equal(raw.realCandidate.status, 'awaitingApproval'); assert.equal(raw.realCandidate.approval, null);
      assert.deepEqual(source(s.root), raw.afterBoundaryAction);
      if (mode === 'stale-real-result') assert.notDeepEqual(source(s.root), before); else assert.deepEqual(source(s.root), before);
    }
    assert.equal(s.changes.list().length, 0); assert.equal(audit(s.root), '');
    raw.afterRejected = source(s.root); raw.rejectedProposalCount = s.changes.list().length; raw.rejectedAudit = audit(s.root);
    assert.deepEqual(scratch(), scratchBefore); raw.scratchAfter = scratch();
    const fresh = next ?? s;
    const freshSource = source(fresh.root); const recovered = await fresh.changes.propose(proposal);
    assert.equal(recovered.status, 'awaitingApproval'); assert.equal(recovered.approval, null); assert.deepEqual(source(fresh.root), freshSource);
    raw.freshProposal = recovered; raw.freshAudit = audit(fresh.root); assert.equal(fresh.changes.list().length, 1);
    if (next) {
      assert.deepEqual(source(next.root), nextBefore);
      const handle = await next.changes.prepareProposalAsync(proposal); next.registry.dispose();
      assert.throws(() => next.changes.persistPreparedProposal(handle), { name: 'AbortError' });
      assert.throws(() => next.changes.persistPreparedProposal(handle), { code: 'CHANGESET_PREPARATION_INVALID' });
      assert.equal(next.changes.list().length, 1); raw.closedHandleRejectedAndConsumed = true;
    }
    assert.deepEqual(scratch(), scratchBefore); raw.finalScratch = scratch(); raw.finalOldSource = source(s.root); raw.finalNewSource = next ? source(next.root) : null;
    return { realWorker: true, rejectedProposalCount: 0, sourcePreservedAtRejection: true, scratchRestored: true, freshProposalAvailable: true, qualification: 'NOT_RUN' };
  } catch (e) { raw.error = e.stack; throw e; }
  finally { s.registry.dispose(); next?.registry.dispose(); put(seed.preset + '-' + mode + '.json', raw); }
} })));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-01-async-authoring-lifetime', 'CURRENT_REAL_WORKER_BOUNDARY_AND_LIFETIME_NOT_GUI_OR_FULL_P89', cases,
  [...new Set([process.argv[1], profilePath, profile.fixture, ...Object.keys(deps.metafile.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(p => resolve('target/debug', p)), ...fixture.presets.flatMap(s => Object.keys(s.sourceHashes).map(p => join(s.root, p)))])], () => artifacts);
