import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson<{ presets: Array<{ root: string; preset: string; sourceHashes: Record<string, string> }> }>(fixturePath), seed = fixture.presets.find(p => p.preset === '2d')!;
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-metadata-mcp'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const fingerprint = workspaceFingerprint(root), operation = { command: 'scene.component.update', input: { scene: 'scenes/main.game.json', objectId: 'fixture:root', componentId: 'fixture:transform', data: { position: { x: 5, y: 6 } } } };
const deps = await build({ entryPoints: [process.argv[1]!, 'studio/server/engine-mcp-server.ts', 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, fixture: fixturePath, fingerprint, actor: 'Actual existing native MCP process tools/call', limitBytes: 262144, qualification: 'NOT_RUN', formalAdmission: false }, null, 2));
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-metadata-mcp', 'ACTUAL_NATIVE_MCP_METADATA_REJECTION_AND_LATER_UNAPPROVED_PREVIEW', [{ id: 'actual-mcp-rejects-oversized-text-and-later-proposal-remains-unapproved', async run() {
  const client = nativeMcpClient(root);
  try {
    for (const proposal of [
      { summary: 'x'.repeat(262144), operations: [operation] },
      { summary: 'R17 description', operations: [{ ...operation, description: 'x'.repeat(262144) }] },
    ]) {
      const r = await client.call<{ ok: boolean; code: string; details: { field: string; maxMetadataBytes: number } }>('change.propose', proposal, true);
      assert.equal(r.ok, false); assert.equal(r.code, 'CHANGESET_METADATA_BUDGET_EXCEEDED'); assert.equal(r.details.maxMetadataBytes, 262144); assert.equal(typeof r.details.field, 'string');
      assert.equal(workspaceFingerprint(root), fingerprint); assert.equal(readdirSync(join(root, '.aigame/local/changes')).length, 0);
    }
    const later = await client.call<{ id: string; status: string; proposalHash: string }>('change.propose', { summary: 'R17 admitted after metadata rejection', operations: [operation] });
    assert.equal(later.status, 'awaitingApproval'); assert(later.id && /^[a-f0-9]{64}$/.test(later.proposalHash));
    assert.equal(readdirSync(join(root, '.aigame/local/changes')).filter(p => p.endsWith('.json')).length, 1); assert.equal(workspaceFingerprint(root), fingerprint);
    return { actualNativeMcp: true, rejectedReviews: 0, laterUnapprovedReview: 1, sourceWrites: 0, laterProposalAvailable: true };
  } finally { await client.close(); }
} }], [process.argv[1]!, fixturePath, preactor, 'docs/design/R17-CHANGESET-METADATA-CONTRACT-v1.json', 'package-lock.json', 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', ...Object.keys(seed.sourceHashes).map(p => join(root, p)), ...Object.keys(deps.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(n => resolve('target/debug', n))]);
