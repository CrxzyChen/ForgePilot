import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparationPath = 'artifacts/engine-functional/r17-changeset-admission-preparation/prepared-q7ox1zz7/preparation.json';
const preparation = readJson<{ changes: Array<{ path: string; beforeSnapshot: string; beforeSha256: string }> }>(preparationPath);
for (const row of preparation.changes) assert.equal(hashFile(row.beforeSnapshot), row.beforeSha256);
if (process.argv[2] === '--old-transaction-child') {
  const root = process.argv[3]!;
  const snapshots = new Map(preparation.changes.map(row => [resolve(row.path).toLowerCase(), row.beforeSnapshot]));
  const hooks = registerHooks({ load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    const snapshot = url.startsWith('file:') ? snapshots.get(fileURLToPath(url).toLowerCase()) : undefined;
    return snapshot ? { ...loaded, source: readFileSync(snapshot, 'utf8') } : loaded;
  } });
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
  const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts');
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
  try {
    const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
    const proposal = service.prepareProposal({ summary: 'Owned pre-admission 17-file transaction', operations: [{ command: 'project.replace', input: { query: 'R17_LEGACY_OWNED_BEFORE', replacement: 'R17_LEGACY_OWNED_AFTER' } }] });
    assert.equal(proposal.files.length, 17);
    // An owned fixture record for the real old preparation, never an applied receipt.
    const directory = join(root, '.aigame/local/changes'); mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, proposal.id.replace(':', '_') + '.json'), JSON.stringify({ ...proposal, approvedFiles: null, originalFiles: null }));
    assert.equal(service.approve(proposal.id).status, 'approved');
    const applied = service.apply(proposal.id); assert.equal(applied.status, 'applied');
    console.log(JSON.stringify({ id: applied.id, proposalHash: applied.proposalHash, files: applied.files.length, status: applied.status, originalMethodsExecuted: ['prepareProposal', 'approve', 'apply'], transactionCount: registry.snapshot().history.transactionCount }));
  } finally { registry.dispose(); hooks.deregister(); }
} else {
  const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath);
  const seed = fixture.presets.find(p => p.preset === '2d')!;
  for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
  const base = resolve('artifacts/engine-functional/r17-legacy-changeset-recovery'); mkdirSync(base, { recursive: true });
  const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'notes'));
  const beforeHashes: Record<string, string> = {};
  for (let i = 1; i <= 17; i++) { const path = `notes/legacy-${i}.txt`; writeFileSync(join(root, path), 'R17_LEGACY_OWNED_BEFORE\n'); beforeHashes[path] = hashFile(join(root, path)); }
  process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
  const dependencies = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
  const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, preparation: preparationPath, beforeHashes, fixture: fixturePath, qualification: 'NOT_RUN' }, null, 2));
  const artifacts: string[] = [];
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-legacy-changeset-recovery', 'REAL_PRECHANGE_17_FILE_TRANSACTION_AND_CURRENT_SHARED_INVERSE', [{ id: 'old-seventeen-owned-files-restored-by-current-addressed-inverse', async run() {
    const child = spawnSync(process.execPath, [process.argv[1]!, '--old-transaction-child', root], { cwd: process.cwd(), env: { ...process.env }, encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
    const stdout = join(out, 'old-transaction-stdout.txt'), stderr = join(out, 'old-transaction-stderr.txt'); writeFileSync(stdout, child.stdout ?? ''); writeFileSync(stderr, `${child.stderr ?? ''}${child.error ?? ''}`); artifacts.push(stdout, stderr);
    assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`); const old = JSON.parse(child.stdout!); assert.equal(old.files, 17); assert.equal(old.status, 'applied');
    const unrelated = join(root, 'notes/unrelated-human.txt'); writeFileSync(unrelated, 'human work survives the owned inverse\n'); const unrelatedHash = hashFile(unrelated);
    const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
    const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts');
    const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
    try {
      const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
      const inverse = await service.proposeRollback({ id: old.id, expectedProposalHash: old.proposalHash, summary: 'Review exact owned legacy inverse' });
      assert.equal(inverse.operations.length, 1); assert.equal(inverse.files.length, 17); assert.equal(inverse.status, 'awaitingApproval');
      assert.throws(() => service.apply(inverse.id), { code: 'CHANGESET_APPROVAL_REQUIRED' });
      assert.equal((await service.approveAsync(inverse.id)).status, 'approved'); assert.equal(service.apply(inverse.id).status, 'applied');
      for (const [path, hash] of Object.entries({ ...seed.sourceHashes, ...beforeHashes })) assert.equal(hashFile(join(root, path)), hash, path);
      assert.equal(hashFile(unrelated), unrelatedHash);
      const observation = join(out, 'observation.json'); writeFileSync(observation, JSON.stringify({ oldTransaction: old, inverseId: inverse.id, restoredFiles: 17, unrelatedFilePreserved: true, allSeedSourceBytesUnchanged: true, approvalStillRequired: true, qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); artifacts.push(observation);
      return { restoredFiles: 17, inverseOperations: 1, unrelatedFilePreserved: true, approvalStillRequired: true, beforeModules: preparation.changes.map(c => ({ path: c.path, sha256: c.beforeSha256 })) };
    } finally { registry.dispose(); }
  } }], [process.argv[1]!, preparationPath, fixturePath, preactor, 'docs/design/R17-LEGACY-CHANGESET-RECOVERY-CONTRACT-v1.json', 'docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json', ...preparation.changes.map(c => c.beforeSnapshot), ...Object.keys(dependencies.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(name => resolve('target/debug', name))], () => artifacts);
}
