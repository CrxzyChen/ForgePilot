import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const preparationPath = 'artifacts/engine-functional/r17-changeset-admission-preparation/prepared-q7ox1zz7/preparation.json';
const preparation = readJson<{ changes: Array<{ path: string; beforeSnapshot: string; beforeSha256: string }> }>(preparationPath);
for (const c of preparation.changes) assert.equal(hashFile(c.beforeSnapshot), c.beforeSha256);
const renames = (count: number) => ({ summary: 'Owned empty file renames', operations: Array.from({ length: count }, (_, i) => ({ command: 'project.file.rename', input: { from: `notes/empty-${i}.txt`, to: `notes/moved-${i}.txt` } })) });
if (process.argv[2] === '--old-empty-diff-child') {
  const root = process.argv[3]!;
  const snapshots = new Map(preparation.changes.map(c => [resolve(c.path).toLowerCase(), c.beforeSnapshot]));
  const hooks = registerHooks({ load(url, context, nextLoad) { const loaded = nextLoad(url, context); const p = url.startsWith('file:') ? snapshots.get(fileURLToPath(url).toLowerCase()) : undefined; return p ? { ...loaded, source: readFileSync(p, 'utf8') } : loaded; } });
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts'); const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts');
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
  try { const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry }); const p = service.prepareProposal(renames(9)); assert.equal(p.files.length, 9); console.log(JSON.stringify({ status: p.status, renames: 9, oldDiffFiles: 9, sourceDeletionsOmitted: 9, observedFromPrechangeBytes: true })); } finally { registry.dispose(); hooks.deregister(); }
} else {
  const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath), seed = fixture.presets.find(p => p.preset === '2d')!;
  for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
  const base = resolve('artifacts/engine-functional/r17-changeset-empty-files'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'notes'));
  for (let i = 0; i < 9; i++) writeFileSync(join(root, 'notes', `empty-${i}.txt`), '');
  process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts'); const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts'); const { workspaceFingerprint } = await import('../../studio/workspace/workspace-fingerprint.ts');
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') }); const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry }); const before = workspaceFingerprint(root);
  const dependencies = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
  const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, fixture: fixturePath, preparation: preparationPath, emptyFiles: 9, sourceFingerprint: before, qualification: 'NOT_RUN', scope: 'Current creation/deletion path accounting; an immutable prechange diagnostic observes old omission. This is not a new pre-implementation failure baseline.' }, null, 2)); const artifacts: string[] = [];
  try { await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-changeset-empty-files', 'EMPTY_FILE_PRESENCE_DIFF_ADMISSION_AND_EXACT_OWNED_INVERSE', [
    { id: 'empty-source-deletions-count-toward-net-file-budget', async run() {
      const child = spawnSync(process.execPath, [process.argv[1]!, '--old-empty-diff-child', root], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 }); const stdout = join(out, 'old-empty-stdout.txt'), stderr = join(out, 'old-empty-stderr.txt'); writeFileSync(stdout, child.stdout ?? ''); writeFileSync(stderr, `${child.stderr ?? ''}${child.error ?? ''}`); artifacts.push(stdout, stderr); assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`); const old = JSON.parse(child.stdout!);
      assert.throws(() => service.prepareProposal(renames(9)), { code: 'CHANGESET_FILE_BUDGET_EXCEEDED' }); await assert.rejects(() => registry.prepareChangeSetProposal(renames(9)), { code: 'CHANGESET_FILE_BUDGET_EXCEEDED' }); assert.equal(workspaceFingerprint(root), before);
      return { oldObservation: old, actualNetFiles: 18, currentDirectAndSharedRejected: true, sourceWrites: 0 };
    } },
    { id: 'sixteen-empty-file-diffs-apply-and-inverse-restore-file-presence', async run() {
      const p = await service.propose(renames(8)); assert.equal(p.files.length, 16);
      const emptyHash = hashFile(join(root, 'notes/empty-0.txt'));
      for (let i = 0; i < 8; i++) { const deleted = p.files.find(f => f.path === `notes/empty-${i}.txt`)!, created = p.files.find(f => f.path === `notes/moved-${i}.txt`)!; assert.equal(deleted.beforeHash, emptyHash); assert.equal(deleted.afterHash, null); assert.equal(created.beforeHash, null); assert.equal(created.afterHash, emptyHash); }
      assert.throws(() => service.apply(p.id), { code: 'CHANGESET_APPROVAL_REQUIRED' }); service.approve(p.id); assert.equal(service.apply(p.id).status, 'applied');
      for (let i = 0; i < 8; i++) { assert(!existsSync(join(root, 'notes', `empty-${i}.txt`))); assert.equal(hashFile(join(root, 'notes', `moved-${i}.txt`)), emptyHash); }
      const inverse = await service.proposeRollback({ id: p.id, expectedProposalHash: p.proposalHash, summary: 'Restore exact empty file presence' }); assert.equal(inverse.files.length, 16); service.approve(inverse.id); assert.equal(service.apply(inverse.id).status, 'applied');
      assert.equal(workspaceFingerprint(root), before); for (let i = 0; i < 9; i++) assert.equal(hashFile(join(root, 'notes', `empty-${i}.txt`)), emptyHash);
      return { netFiles: 16, sourceAndDestinationHashesReviewed: true, deletionPresenceChecked: true, inverseByteDifferences: 0, unrelatedNinthFilePreserved: true, approvalStillRequired: true };
    } },
  ], [process.argv[1]!, preparationPath, fixturePath, preactor, 'docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json', ...preparation.changes.map(c => c.beforeSnapshot), ...Object.keys(dependencies.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(name => resolve('target/debug', name))], () => artifacts); } finally { registry.dispose(); }
}
