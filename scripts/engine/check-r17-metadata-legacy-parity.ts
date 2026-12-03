import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const preparationPath = 'artifacts/engine-functional/r17-changeset-metadata-preparation/prepared-quekniw1/preparation.json';
const preparation = readJson<{ changes: Array<{ path: string; beforeSnapshot: string; beforeSha256: string }> }>(preparationPath);
for (const c of preparation.changes) assert.equal(hashFile(c.beforeSnapshot), c.beforeSha256);
const examples = [
  { summary: '  R17 trimmed summary  ', operations: [{ command: 'project.file.create', input: { path: 'notes/parity.txt', content: 'detached source\n' }, description: '  Exact description 😀\n  ' }] },
  { summary: 'R17 omitted description', operations: [{ command: 'project.file.create', input: { path: 'notes/parity.txt', content: 'detached source\n' } }] },
  { summary: 'R17 empty description', operations: [{ command: 'project.file.create', input: { path: 'notes/parity.txt', content: 'detached source\n' }, description: ' \t\n ' }] },
];
const oldProposal = { summary: 'Actual old oversized metadata ' + 'x'.repeat(262144), operations: [{ command: 'project.file.create', input: { path: 'notes/legacy-metadata.txt', content: 'Actual old owned source bytes.\n' } }] };
if (process.argv[2] === '--old-child') {
  const snapshots = new Map(preparation.changes.map(c => [resolve(c.path).toLowerCase(), c.beforeSnapshot]));
  const hooks = registerHooks({ load(url, context, nextLoad) {
    const loaded = nextLoad(url, context), snapshot = url.startsWith('file:') ? snapshots.get(fileURLToPath(url).toLowerCase()) : undefined;
    return snapshot ? { ...loaded, source: readFileSync(snapshot, 'utf8') } : loaded;
  } });
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
  const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts');
  const root = process.argv[3]!, registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
  try {
    const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
    const parity = examples.map(p => { const c = service.prepareProposal(p); return { summary: c.summary, operations: c.operations, proposalHash: c.proposalHash, baseFingerprint: c.baseFingerprint, files: c.files }; });
    const old = service.prepareProposal(oldProposal), metadataBytes = Buffer.byteLength(JSON.stringify([old.summary, ...old.operations.flatMap(o => [o.command, o.description])]));
    assert(metadataBytes > 262144);
    const dir = join(root, '.aigame/local/changes'); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, old.id.replace(':', '_') + '.json'), JSON.stringify({ ...old, approvedFiles: null, originalFiles: null }));
    assert.equal(service.approve(old.id).status, 'approved'); assert.equal(service.apply(old.id).status, 'applied');
    console.log(JSON.stringify({ parity, old: { id: old.id, proposalHash: old.proposalHash, metadataBytes, applied: true, actualMethods: ['prepareProposal', 'approve', 'apply'] } }));
  } finally { registry.dispose(); hooks.deregister(); }
} else {
  const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
  const fixture = readJson<{ presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath), seed = fixture.presets.find(p => p.preset === '2d')!;
  for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
  const base = resolve('artifacts/engine-functional/r17-metadata-legacy-parity'); mkdirSync(base, { recursive: true });
  const out = mkdtempSync(join(base, 'run-')), oldRoot = join(out, 'old-project'), currentRoot = join(out, 'current-project');
  for (const root of [oldRoot, currentRoot]) { cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'notes')); }
  process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
  const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
  const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts');
  const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
  const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, fixture: fixturePath, preparation: preparationPath, beforeSnapshots: preparation.changes, oldMethods: 'Actual frozen pre-metadata admission prepare/approve/apply', qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
  const artifacts: string[] = []; let old: { id: string; proposalHash: string; metadataBytes: number; applied: boolean };
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-metadata-legacy-parity', 'ACTUAL_FROZEN_BEFORE_SEMANTICS_AND_OLD_APPLIED_METADATA_RECOVERY', [
    { id: 'admitted-proposal-trim-fallback-hash-and-diffs-match-actual-frozen-before', async run() {
      const child = spawnSync(process.execPath, [process.argv[1]!, '--old-child', oldRoot], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 });
      const stdout = join(out, 'old-stdout.txt'), stderr = join(out, 'old-stderr.txt'); writeFileSync(stdout, child.stdout ?? ''); writeFileSync(stderr, `${child.stderr ?? ''}${child.error ?? ''}`); artifacts.push(stdout, stderr);
      assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`); const result = JSON.parse(child.stdout!); old = result.old;
      assert(old.applied && old.metadataBytes > 262144);
      const registry = new StudioCommandRegistry({ projectRoot: currentRoot, kernelCliPath: resolve('target/debug/kernelctl.exe') });
      try {
        const service = new StudioChangeSetService({ projectRoot: currentRoot, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
        for (const [i, input] of examples.entries()) {
          for (const c of [service.prepareProposal(input), await registry.prepareChangeSetProposal(input)]) {
            assert.deepEqual({ summary: c.summary, operations: c.operations, proposalHash: c.proposalHash, baseFingerprint: c.baseFingerprint, files: c.files }, result.parity[i]);
          }
        }
        return { actualFrozenBefore: true, proposalsCompared: 3, directAndSharedEqual: true, exactHashesAndDiffsPreserved: true };
      } finally { registry.dispose(); }
    } },
    { id: 'new-bounded-label-inverse-of-actual-old-oversized-label-restores-owned-source', async run() {
      assert(old?.applied); const unrelated = join(oldRoot, 'notes/unrelated-human.txt'); writeFileSync(unrelated, 'Unowned human source remains.\n'); const unrelatedHash = hashFile(unrelated);
      const registry = new StudioCommandRegistry({ projectRoot: oldRoot, kernelCliPath: resolve('target/debug/kernelctl.exe') });
      try {
        const service = new StudioChangeSetService({ projectRoot: oldRoot, kernelCliPath: resolve('target/debug/kernelctl.exe'), registry });
        const inverse = await service.proposeRollback({ id: old.id, expectedProposalHash: old.proposalHash, summary: 'Review exact old source inverse' });
        assert.equal(inverse.status, 'awaitingApproval'); assert.throws(() => service.apply(inverse.id), { code: 'CHANGESET_APPROVAL_REQUIRED' });
        await service.approveAsync(inverse.id); assert.equal(service.apply(inverse.id).status, 'applied');
        for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(oldRoot, p)), h);
        assert.equal(hashFile(unrelated), unrelatedHash); assert.equal(service.read(old.id).summary, oldProposal.summary);
        const { existsSync } = await import('node:fs'); assert(!existsSync(join(oldRoot, 'notes/legacy-metadata.txt')));
        return { oldStoredMetadataBytes: old.metadataBytes, newLabelBounded: true, approvalStillRequired: true, restoredOwnedPaths: 1, unrelatedSourcePreserved: true, oldRecordUnchanged: true, oldMetadataQualification: false };
      } finally { registry.dispose(); }
    } },
  ], [process.argv[1]!, fixturePath, preactor, preparationPath, 'docs/design/R17-CHANGESET-METADATA-CONTRACT-v1.json', 'package-lock.json', 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', ...preparation.changes.map(c => c.beforeSnapshot), ...Object.keys(deps.metafile!.inputs), ...[oldRoot, currentRoot].flatMap(root => Object.keys(seed.sourceHashes).map(p => join(root, p))), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(n => resolve('target/debug', n))], () => artifacts);
}
