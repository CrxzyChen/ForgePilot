import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import type { ChangeSetProposalInput } from '../../studio/contracts/commands/changesets.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const contract = 'docs/design/R17-CHANGESET-METADATA-CONTRACT-v1.json';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ version: string; presets: Array<{ root: string; preset: string; sourceHashes: Record<string, string> }> }>(fixturePath);
assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
const base = resolve('artifacts/engine-functional/r17-changeset-metadata'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe') });
const scratch = join(out, 'direct-preview'); mkdirSync(scratch);
const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), previewDirectory: scratch, registry });
const operation = { command: 'scene.component.update', input: { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 5, y: 6 } } } };
const limit = 262144;
const textArray = (p: ChangeSetProposalInput) => [p.summary, ...p.operations.flatMap(o => [o.command, o.description ?? ''])];
const bytes = (p: ChangeSetProposalInput) => Buffer.byteLength(JSON.stringify(textArray(p)));
const padded = (target: number, field: 'summary' | 'description', token = 'x') => {
  const p: ChangeSetProposalInput = { summary: field === 'summary' ? '' : 'R17 metadata probe', operations: [{ ...structuredClone(operation), description: '' }] };
  const available = target - bytes(p), cost = Buffer.byteLength(JSON.stringify(token)) - 2;
  const value = token.repeat(Math.floor(available / cost)) + 'x'.repeat(available % cost);
  if (field === 'summary') p.summary = value; else p.operations[0]!.description = value;
  assert.equal(bytes(p), target); return p;
};
const probes = [
  { id: 'oversized-summary-rejected-at-direct-and-shared-entries', proposal: padded(limit + 1, 'summary') },
  { id: 'oversized-single-description-rejected-at-direct-and-shared-entries', proposal: padded(limit + 1, 'description') },
  { id: 'aggregate-sixteen-descriptions-rejected-at-direct-and-shared-entries', proposal: { summary: 'R17 aggregate metadata', operations: Array.from({ length: 16 }, () => ({ ...structuredClone(operation), description: 'x'.repeat(20000) })) } },
];
for (const p of probes) assert(bytes(p.proposal) > limit);
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const before = workspaceFingerprint(root), observations: unknown[] = [];
const preactor = join(out, 'preactor.json');
writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, baseline, fixture: fixturePath, sourceFingerprint: before, limitBytes: limit, probes: probes.map(p => ({ id: p.id, metadataBytes: bytes(p.proposal), payloadSha256: createHash('sha256').update(JSON.stringify(p.proposal)).digest('hex') })), qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
const checkUnchanged = () => {
  assert.equal(workspaceFingerprint(root), before); assert.deepEqual(readdirSync(scratch), []);
  const persisted = join(root, '.aigame/local/changes'); assert(!existsSync(persisted) || readdirSync(persisted).length === 0);
};
const entries = ['direct', 'shared'] as const;
const prepare = (entry: typeof entries[number], p: ChangeSetProposalInput) => entry === 'direct' ? service.prepareProposal(p) : registry.prepareChangeSetProposal(p);
const cases: EngineCase[] = probes.map(probe => ({ id: probe.id, async run() {
  const outcomes = [];
  for (const entry of entries) {
    try { const result = await prepare(entry, probe.proposal); outcomes.push({ entry, status: 'ACCEPTED', proposalStatus: result.status, returnedTextBytes: bytes({ summary: result.summary, operations: result.operations }) }); }
    catch (reason) { const e = reason as Error & { code?: string; details?: unknown }; outcomes.push({ entry, status: 'REJECTED', code: e.code, message: e.message, details: e.details }); }
  }
  observations.push({ id: probe.id, submittedTextBytes: bytes(probe.proposal), outcomes }); checkUnchanged();
  for (const o of outcomes) assert.equal('code' in o ? o.code : undefined, 'CHANGESET_METADATA_BUDGET_EXCEEDED', JSON.stringify(o));
  return { outcomes, sourceWrites: 0, persistedProposals: 0, scratchCleaned: true };
} }));
if (!baseline) {
  for (const [name, token] of [['ascii', 'x'], ['non-bmp', '😀'], ['json-escapes', '\n"\\\u0000'], ['unpaired-surrogate', '\ud800']] as const) cases.push({ id: `inclusive-${name}-actual-proposal-boundaries`, async run() {
    for (const field of ['summary', 'description'] as const) for (const entry of entries) {
      const exact = padded(limit, field, token), result = await prepare(entry, exact);
      assert.equal(result.status, 'awaitingApproval'); assert.equal(result.summary, exact.summary.trim());
      assert.equal(result.operations[0]!.description, exact.operations[0]!.description?.trim() || operation.command);
      await assert.rejects(async () => prepare(entry, padded(limit + 1, field, token)), { code: 'CHANGESET_METADATA_BUDGET_EXCEEDED' });
    }
    checkUnchanged(); return { exactMetadataBytes: limit, oneByteOver: limit + 1, actualDirectAndShared: true, bothTextFields: true, sourceWrites: 0, persistedProposals: 0 };
  } });
  cases.push({ id: 'invalid-description-and-command-text-admission', async run() {
    for (const entry of entries) {
      await assert.rejects(async () => prepare(entry, { summary: 'R17 invalid description', operations: [{ ...operation, description: 42 as unknown as string }] }), { code: 'CHANGESET_ARGUMENT_INVALID' });
      await assert.rejects(async () => prepare(entry, { summary: 'R17 command admission', operations: [{ command: 'x'.repeat(limit), input: {} }] }), { code: 'CHANGESET_METADATA_BUDGET_EXCEEDED' });
      const valid = await prepare(entry, { summary: '  R17 valid later  ', operations: [{ ...operation, description: '   ' }] });
      assert.equal(valid.summary, 'R17 valid later'); assert.equal(valid.operations[0]!.description, operation.command);
    }
    checkUnchanged(); return { invalidDescriptionRejected: true, semanticCommandTextBounded: true, laterProposalAvailable: true, trimAndFallbackPreserved: true, sourceWrites: 0 };
  } });
  cases.push({ id: 'rejected-persistence-and-later-approval-required', async run() {
    for (const p of probes) await assert.rejects(service.propose(p.proposal), { code: 'CHANGESET_METADATA_BUDGET_EXCEEDED' });
    checkUnchanged(); const stored = await service.propose({ summary: 'R17 admitted persisted metadata', operations: [operation] });
    assert.equal(stored.status, 'awaitingApproval'); assert.equal(stored.approval, null); assert.equal(service.list().length, 1);
    assert.throws(() => service.apply(stored.id), { code: 'CHANGESET_APPROVAL_REQUIRED' });
    assert.equal(workspaceFingerprint(root), before); assert.deepEqual(readdirSync(scratch), []);
    return { rejectedReviews: 0, laterStoredReviews: 1, laterApprovalStillRequired: true, sourceWrites: 0 };
  } });
}
try {
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-changeset-metadata', baseline ? 'BASELINE' : 'ACTUAL_DIRECT_SHARED_METADATA_ADMISSION_NOT_COMPLETE_RETURN_OR_MEMORY_QUALIFICATION', cases, [process.argv[1]!, contract, 'docs/design/R17-METADATA-CHECKER-CORRECTION-v2.json', fixturePath, preactor, 'docs/design/R17-AUTHORING-CONTRACT-v1.json', 'package-lock.json', 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', ...Object.keys(seed.sourceHashes).map(p => join(root, p)), ...Object.keys(deps.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(n => resolve('target/debug', n))], () => { const p = join(out, 'observations.json'); writeFileSync(p, JSON.stringify({ observations, qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); return [p]; });
} finally { registry.dispose(); }
