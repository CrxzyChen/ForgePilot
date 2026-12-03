import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { ChangeSetProposalInput } from '../../studio/contracts/commands/changesets.ts';

const baseline = process.argv.includes('--baseline');
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ version: string; presets: Array<{ root: string; preset: string; sourceHashes: Record<string, string> }> }>(fixturePath);
assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
const seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, path)), hash);
const base = resolve('artifacts/engine-functional/r17-changeset-admission'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
mkdirSync(join(root, 'notes'));
for (let i = 1; i <= 17; i++) writeFileSync(join(root, 'notes', `budget-${i}.txt`), 'R17_OWNED_FILE_BUDGET_PROBE\n');
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts');
const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts');
const { workspaceFingerprint } = await import('../../studio/workspace/workspace-fingerprint.ts');
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe') });
const scratch = join(out, 'direct-preview'); mkdirSync(scratch);
const service = new StudioChangeSetService({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), previewDirectory: scratch, registry });
const operation = { command: 'scene.component.update', input: { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 5, y: 6 } } } };
const byteBudget = 4 * 1024 * 1024;
const padded = (bytes: number) => {
  const input = { ...operation.input, r17BudgetProbe: '' };
  input.r17BudgetProbe = 'x'.repeat(bytes - Buffer.byteLength(JSON.stringify(input)));
  assert.equal(Buffer.byteLength(JSON.stringify(input)), bytes);
  return { ...operation, input };
};
const probes: Array<{ id: string; proposal: ChangeSetProposalInput; code: string }> = [
  { id: 'seventeen-operations-rejected-at-direct-and-shared-entries', proposal: { summary: 'R17 operation admission', operations: Array.from({ length: 17 }, () => structuredClone(operation)) }, code: 'CHANGESET_OPERATION_BUDGET_EXCEEDED' },
  { id: 'over-four-mib-input-rejected-at-direct-and-shared-entries', proposal: { summary: 'R17 input admission', operations: [padded(byteBudget + 1)] }, code: 'CHANGESET_INPUT_BUDGET_EXCEEDED' },
  { id: 'seventeen-net-files-rejected-at-direct-and-shared-entries', proposal: { summary: 'R17 net file admission', operations: [{ command: 'project.replace', input: { query: 'R17_OWNED_FILE_BUDGET_PROBE', replacement: 'R17_REPLACED_OWNED_PROBE' } }] }, code: 'CHANGESET_FILE_BUDGET_EXCEEDED' },
];
const dependencies = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const before = workspaceFingerprint(root);
const observations: unknown[] = [];
const preactor = join(out, 'preactor.json');
writeFileSync(preactor, JSON.stringify({ fixture: fixturePath, fixtureSha256: hashFile(fixturePath), baseline, sourceFingerprint: before, extraFiles: 17, actorsStarted: 0, probes: probes.map(p => ({ id: p.id, code: p.code, operations: p.proposal.operations.length, inputBytes: p.proposal.operations.map(o => Buffer.byteLength(JSON.stringify(o.input ?? {}))), payloadSha256: createHash('sha256').update(JSON.stringify(p.proposal)).digest('hex') })), qualification: 'NOT_RUN' }, null, 2));
const sourceInputs = Object.keys(seed.sourceHashes).map(path => join(root, path));
sourceInputs.push(...Array.from({ length: 17 }, (_, i) => join(root, 'notes', `budget-${i + 1}.txt`)));
const cases = probes.map(probe => ({ id: probe.id, async run() {
  const outcomes = [];
  for (const entry of ['direct', 'shared'] as const) {
    try {
      const result = entry === 'direct' ? service.prepareProposal(probe.proposal) : await registry.prepareChangeSetProposal(probe.proposal);
      outcomes.push({ entry, status: 'ACCEPTED', proposalStatus: result.status, operations: result.operations.length, netFiles: result.files.length });
    } catch (reason) { const error = reason as Error & { code?: string }; outcomes.push({ entry, status: 'REJECTED', code: error.code, message: error.message }); }
  }
  observations.push({ id: probe.id, outcomes });
  assert.equal(workspaceFingerprint(root), before);
  assert.deepEqual(readdirSync(scratch), []);
  const persisted = join(root, '.aigame/local/changes'); assert(!existsSync(persisted) || readdirSync(persisted).length === 0);
  for (const outcome of outcomes) assert.equal('code' in outcome ? outcome.code : undefined, probe.code, JSON.stringify(outcome));
  return { outcomes, sourceWrites: 0, persistedProposals: 0, scratchCleaned: true };
} }));
if (!baseline) cases.push({ id: 'inclusive-operation-input-and-net-file-boundaries-and-later-proposal', async run() {
  const exactInput = { summary: 'R17 exact 4 MiB JSON input', operations: [padded(byteBudget)] };
  for (const entry of ['direct', 'shared'] as const) {
    const result = entry === 'direct' ? service.prepareProposal(exactInput) : await registry.prepareChangeSetProposal(exactInput);
    assert.equal(result.status, 'awaitingApproval'); assert.equal(result.files.length, 1);
  }
  const exactCount = service.prepareProposal({ summary: 'R17 exact 16 operations and files', operations: Array.from({ length: 16 }, (_, i) => ({ command: 'project.file.create', input: { path: `notes/exact-limit-${i}.txt`, content: 'owned in-budget file\n' } })) });
  assert.equal(exactCount.operations.length, 16); assert.equal(exactCount.files.length, 16);
  const fresh = await registry.prepareChangeSetProposal({ summary: 'R17 later proposal', operations: [operation] });
  assert.equal(fresh.status, 'awaitingApproval'); assert.equal(workspaceFingerprint(root), before); assert.deepEqual(readdirSync(scratch), []);
  return { outcomes: [], sourceWrites: 0, persistedProposals: 0, scratchCleaned: true, exactInputBytes: byteBudget, exactOperationCount: 16, exactNetFiles: 16, freshLaterProposal: true };
} });
try {
  await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-changeset-admission', baseline ? 'BASELINE' : 'ACTUAL_DIRECT_AND_SHARED_PROPOSAL_ADMISSION_NOT_COMPLETE_BUDGET_QUALIFICATION', cases, [process.argv[1]!, fixturePath, preactor, 'docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json', 'docs/design/R17-AUTHORING-CONTRACT-v1.json', ...sourceInputs, ...Object.keys(dependencies.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(name => resolve('target/debug', name))], () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify({ observations, qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); return [path]; });
} finally { registry.dispose(); }
