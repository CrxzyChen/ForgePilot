import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { envelopeClient } from './r17-envelope-mcp-client.mjs';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed = readJson(fixturePath).presets.find(p => p.preset === '2d');
for (const [p, h] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(seed.root, p)), h);
const base = resolve('artifacts/engine-functional/r17-mcp-wire-review'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); cpSync(seed.root, root, { recursive: true });
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'owned-service');
const transcript = join(out, 'wire.jsonl'), sha = value => createHash('sha256').update(value).digest('hex');
const deps = await build({ entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts', 'studio/workspace/compute-service-host.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-mcp-wire-review', 'CURRENT_REVIEW_PROTOCOL_WITH_PRE_DISPATCH_METADATA', [{ id: 'complete-review-after-rejected-metadata', async run() {
  const before = workspaceFingerprint(root), client = envelopeClient(root, transcript);
  const call = async (name, args, errorCode) => {
    const reply = await client.call(name, args); assert(reply.bytes <= 262144);
    assert.equal(reply.result.isError, !!errorCode);
    if (errorCode) assert.equal(reply.result.structuredContent.code, errorCode);
    return reply.result.structuredContent;
  };
  try {
    const content = 'a'.repeat(140000);
    const change = await call('change.propose', { summary: 'Wire review regression', operations: [{ command: 'project.file.create', input: { path: 'notes/wire-review.txt', content } }] });
    for (let i = 0; i < 9; i++) await assert.rejects(client.call('change.read', { id: change.id }, 'i'.repeat(262144)), /Invalid request identity or progress token/);
    const manifest = await call('change.read', { id: change.id }); assert.equal(manifest.version, 'changeset-review/2'); assert.equal(manifest.approvalGranted, false);
    const binding = { id: change.id, proposalHash: change.proposalHash, session: manifest.delivery.session };
    await call('change.review_complete', { ...binding, snapshotHash: manifest.delivery.snapshotHash }, 'REVIEW_DELIVERY_INCOMPLETE');
    const fileArgs = { id: change.id, proposalHash: change.proposalHash, path: 'notes/wire-review.txt', side: 'after', limit: 32768 };
    await call('change.read_file', { ...fileArgs, proposalHash: '0'.repeat(64) }, 'CHANGESET_REVIEW_STALE');
    await call('change.read_file', { ...fileArgs, path: 'notes/not-owned.txt' }, 'CHANGESET_REVIEW_FILE_NOT_FOUND');
    let json = '';
    for (let index = 0; index < manifest.delivery.pageCount; index++) {
      const page = await call('change.review_page', { ...binding, index });
      assert.equal(page.offset, json.length); assert.equal(page.fragmentHash, sha(page.jsonFragment)); assert.equal(page.snapshotHash, manifest.delivery.snapshotHash); json += page.jsonFragment;
    }
    assert.equal(sha(json), manifest.delivery.snapshotHash); assert.equal(Buffer.byteLength(json), manifest.delivery.utf8Bytes);
    const snapshot = JSON.parse(json); assert.equal(snapshot.change.approval, null); assert.equal(snapshot.change.operations[0].input.content, content); assert.equal(snapshot.change.files[0].afterText, content);
    const receipt = await call('change.review_complete', { ...binding, snapshotHash: manifest.delivery.snapshotHash }); assert.equal(receipt.approvalGranted, false);
    await call('change.review_cancel', { session: binding.session });
    assert.equal(workspaceFingerprint(root), before);
    return { rejectedIdentities: 9, pages: manifest.delivery.pageCount, exactSnapshotReconstructed: true, originalApprovalNullInsideSnapshot: true, staleAndOutOfScopeRejected: true, incompleteDeliveryRejected: true, noApprovalGranted: true, sourceWrites: 0 };
  } finally { await client.close(); }
} }], [process.argv[1], fixturePath, 'docs/design/R17-MCP-WIRE-CONTRACT-v1.json', ...Object.keys(deps.metafile.inputs), ...Object.keys(seed.sourceHashes).map(p => join(root, p))], () => [transcript]);
