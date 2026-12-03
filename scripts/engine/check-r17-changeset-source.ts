import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { ChangeSetProposalInput } from '../../studio/contracts/commands/changesets.ts';

const baseline = process.argv.includes('--baseline');
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ version: string; presets: Array<{ preset: string; root: string; sourceHashes: Record<string, string> }> }>(fixturePath); assert.equal(fixture.version, 'r17-neutral-authoring-source/5'); const seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-changeset-source'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const { StudioCommandRegistry } = await import('../../studio/workspace/studio-command-registry.ts'); const { StudioChangeSetService } = await import('../../studio/workspace/changesets/index.ts'); const { workspaceFingerprint, WORKSPACE_FINGERPRINT_EXCLUDED } = await import('../../studio/workspace/workspace-fingerprint.ts');
function inventory(root: string) { let bytes = 0, files = 0, depth = 0; const paths: string[] = []; const walk = (dir: string, level: number) => { depth = Math.max(depth, level); for (const e of readdirSync(dir, { withFileTypes: true })) { if (e.isDirectory() && WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name)) continue; const p = join(dir, e.name); if (e.isDirectory()) walk(p, level + 1); else { bytes += statSync(p).size; files++; paths.push(p); } } }; walk(root, 0); return { bytes, files, depth, paths }; }
const sceneOperation = { command: 'scene.component.update', input: { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 5, y: 6 } } } };
const createOperation = { command: 'project.file.create', input: { path: 'notes/candidate-added.txt', content: 'x' } };
const specs = [
  { id: 'initial-source-over-32-mib', code: 'CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED', bytes: 33554433, files: 0, depth: 0, operation: sceneOperation },
  { id: 'initial-source-over-4096-files', code: 'CHANGESET_SOURCE_FILE_BUDGET_EXCEEDED', bytes: 0, files: 4097, depth: 0, operation: sceneOperation },
  { id: 'candidate-source-over-32-mib', code: 'CHANGESET_SOURCE_BYTE_BUDGET_EXCEEDED', bytes: 33554432, files: 0, depth: 0, operation: createOperation },
  { id: 'candidate-source-over-4096-files', code: 'CHANGESET_SOURCE_FILE_BUDGET_EXCEEDED', bytes: 0, files: 4096, depth: 0, operation: createOperation },
  { id: 'source-depth-over-128', code: 'CHANGESET_SOURCE_TRAVERSAL_BUDGET_EXCEEDED', bytes: 0, files: 0, depth: 129, operation: sceneOperation },
];
const projects = specs.map(spec => {
  const root = join(out, spec.id); cpSync(seed.root, root, { recursive: true }); mkdirSync(join(root, 'notes'));
  const initial = inventory(root);
  if (spec.bytes) writeFileSync(join(root, 'notes/source-size.bin'), Buffer.alloc(spec.bytes - initial.bytes, 0x5a));
  for (let i = 0; i < spec.files - initial.files; i++) writeFileSync(join(root, 'notes', `count-${String(i).padStart(5, '0')}.txt`), '');
  if (spec.depth) { let p = root; for (let i = 0; i < spec.depth; i++) { p = join(p, 'd'); mkdirSync(p); } }
  const measured = inventory(root); if (spec.bytes) assert.equal(measured.bytes, spec.bytes); if (spec.files) assert.equal(measured.files, spec.files); if (spec.depth) assert.equal(measured.depth, spec.depth);
  return { ...spec, root, measured, fingerprint: workspaceFingerprint(root), proposal: { summary: spec.id, operations: [spec.operation] } as ChangeSetProposalInput };
});
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, baseline, fixture: fixturePath, projects: projects.map(p => ({ id: p.id, expectedCode: p.code, sourceBytes: p.measured.bytes, sourceFiles: p.measured.files, depth: p.measured.depth, fingerprint: p.fingerprint, sourceHashes: Object.fromEntries(p.measured.paths.map(f => [relative(p.root, f).replaceAll('\\', '/'), hashFile(f)])) })), qualification: 'NOT_RUN' }, null, 2)); const observations: unknown[] = [];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-changeset-source', baseline ? 'BASELINE' : 'ACTUAL_INITIAL_AND_CANDIDATE_SOURCE_BOUNDS_NOT_FULL_QUALIFICATION', projects.map(p => ({ id: p.id, async run() {
  const registry = new StudioCommandRegistry({ projectRoot: p.root, kernelCliPath: resolve('target/debug/kernelctl.exe') }); const scratch = join(out, `${p.id}-scratch`); mkdirSync(scratch); const service = new StudioChangeSetService({ projectRoot: p.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), previewDirectory: scratch, registry });
  const outcomes = [];
  try {
    for (const entry of ['direct', 'shared'] as const) try { const r = entry === 'direct' ? service.prepareProposal(p.proposal) : await registry.prepareChangeSetProposal(p.proposal); outcomes.push({ entry, status: 'ACCEPTED', proposalStatus: r.status, netFiles: r.files.length }); } catch (reason) { const e = reason as Error & { code?: string }; outcomes.push({ entry, status: 'REJECTED', code: e.code, message: e.message }); }
    observations.push({ id: p.id, outcomes }); assert.equal(workspaceFingerprint(p.root), p.fingerprint); assert.deepEqual(readdirSync(scratch), []); const persisted = join(p.root, '.aigame/local/changes'); assert(!existsSync(persisted) || readdirSync(persisted).length === 0);
    for (const o of outcomes) assert.equal('code' in o ? o.code : undefined, p.code, JSON.stringify(o));
    return { outcomes, sourceWrites: 0, persistedProposals: 0, scratchCleaned: true, sourceBytes: p.measured.bytes, sourceFiles: p.measured.files, sourceDepth: p.measured.depth };
  } finally { registry.dispose(); }
} })), [process.argv[1]!, fixturePath, preactor, 'docs/design/R17-CHANGESET-SOURCE-CONTRACT-v1.json', 'docs/design/R17-AUTHORING-CONTRACT-v1.json', ...projects.flatMap(p => p.measured.paths), ...Object.keys(deps.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(n => resolve('target/debug', n))], () => { const p = join(out, 'observations.json'); writeFileSync(p, JSON.stringify({ observations, qualification: 'NOT_RUN', formalAdmission: false }, null, 2)); return [p]; });
