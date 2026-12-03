import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';
import { MaterialAuthoringService } from '../studio/model/material-authoring-service.ts';
import { modelSourceHash } from '../studio/model/model-build.ts';
import { materialGenerationRequest } from '../studio/electron/renderer/material-generation-request.ts';
import { candidateInspectionResult } from '../studio/server/mcp-result-projections.ts';

// One PNG follows the production adapter/broker/transaction path. Only HTTP is
// simulated. This is neither paid-provider fidelity nor Copilot authorship.
const evidence = mkdtempSync(resolve('artifacts/p43-generated-material-'));
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const { root } = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'texture',
  name: 'Generated material integration fixture',
  preset: 'empty-3d',
  initializeGit: false,
});
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
});
let delegatedProposal: { id: string; hash: string } | null = null;
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
  authorizeDelegatedReview: (change) =>
    delegatedProposal?.id === change.id &&
    delegatedProposal.hash === change.proposalHash
      ? 'delegated-review:test-only'
      : null,
});
const manifestPath = join(root, 'assets/asset-manifest.json');
const baseline = readFileSync(manifestPath, 'utf8');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);
const pngHash = createHash('sha256').update(png).digest('hex');
let requests = 0;
const broker = new StudioAssetJobBroker({
  projectRoot: root,
  registry,
  changes,
  getCredentialRef: () => 'integration-fixture',
  resolveCredential: () => 'TEST_ONLY_NOT_A_REAL_SECRET',
  getApprovalPolicy: () => ({ mode: 'always', autoApproveMaxCny: 0 }),
  fetchImpl: async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    assert.equal(url, 'https://api.openai.com/v1/images/generations');
    assert.equal(typeof init?.body, 'string');
    const body = JSON.parse(init!.body as string);
    assert.equal(body.model, 'gpt-image-2');
    assert.equal(body.output_format, 'png');
    assert(body.prompt.includes('assets/materials/generated.material.json'));
    requests++;
    return new Response(
      JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }),
      { headers: { 'content-type': 'application/json' } },
    );
  },
});
const path = 'assets/materials/generated.material.json';
const draft = materialGenerationRequest(path, 'Fixture', 'baseColorTexture');
const job = broker.submit({
  ...draft,
  providerId: 'openai',
  modelId: 'gpt-image-2',
  variants: 1,
});
assert.equal((await broker.runAsync(job.id)).status, 'awaitingApproval');
assert.equal(requests, 0);
const generated = await broker.approveAndRun(job.id);
assert.equal(generated.status, 'awaitingReview');
assert.equal(requests, 1);
assert.equal(readFileSync(manifestPath, 'utf8'), baseline);
assert.equal(generated.candidates[0]!.sha256, pngHash);
const inspection = broker.inspectCandidate(job.id, generated.candidates[0]!.id);
assert.equal(inspection.image?.mimeType, 'image/png');
assert.deepEqual(Buffer.from(inspection.image!.data, 'base64'), png);
const projected = candidateInspectionResult(inspection);
assert.equal(projected.content.length, 2);
assert.equal(projected.content[1]!.type, 'image');
assert(
  !JSON.stringify(projected.structuredContent).includes(png.toString('base64')),
);
assert(!projected.content[0]!.text!.includes(png.toString('base64')));
assert.equal(
  candidateInspectionResult({ candidate: {}, image: null }).content.length,
  1,
);
assert.equal(readFileSync(manifestPath, 'utf8'), baseline);
const candidatePath = join(root, generated.candidates[0]!.path);
writeFileSync(candidatePath, Buffer.from('tampered'));
assert.throws(
  () => broker.inspectCandidate(job.id, generated.candidates[0]!.id),
  /哈希/,
);
writeFileSync(candidatePath, png);
const selected = await broker.select(
  job.id,
  generated.candidates[0]!.id,
  'configured-policy',
  { reason: 'Test-only delegated review; not a real human acceptance.' },
);
assert.equal(selected.status, 'awaitingImportApproval');
assert.equal(readFileSync(manifestPath, 'utf8'), baseline);
const importProposal = changes.read(selected.importChangeSetId!);
assert.throws(
  () =>
    changes.approveByDelegatedReview(
      importProposal.id,
      importProposal.proposalHash,
    ),
  /委托/,
);
delegatedProposal = {
  id: importProposal.id,
  hash: importProposal.proposalHash,
};
assert.throws(
  () => changes.approveByDelegatedReview(importProposal.id, 'stale'),
  /委托/,
);
const approvedImport = changes.approveByDelegatedReview(
  importProposal.id,
  importProposal.proposalHash,
);
assert.equal(approvedImport.approval?.authority?.kind, 'delegated-review');
delegatedProposal = null;
assert.throws(() => changes.apply(importProposal.id), /撤销/);
assert.equal(readFileSync(manifestPath, 'utf8'), baseline);
delegatedProposal = {
  id: importProposal.id,
  hash: importProposal.proposalHash,
};
changes.apply(selected.importChangeSetId!);
const imported = broker.list().find((value) => value.id === job.id)!;
assert.equal(imported.status, 'imported');
const manifestAfterImport = readFileSync(manifestPath, 'utf8');
const asset = JSON.parse(manifestAfterImport).assets.find(
  (value: { id: string }) => value.id === imported.importedAssetId,
);
assert.equal(asset.sha256, pngHash);
assert.deepEqual(readFileSync(join(root, asset.path)), png);
const material = {
  schemaVersion: '1.0.0',
  materialId: 'material:generated',
  name: 'Generated integration fixture',
  baseColor: [1, 1, 1, 1],
  baseColorTexture: { resourceId: imported.importedAssetId },
};
const change = await changes.propose({
  summary: 'Bind adapter-produced PNG to material (test fixture)',
  operations: [
    {
      command: 'material.create',
      input: {
        path,
        material,
        expectedSourceHash: null,
        expectedManifestHash: modelSourceHash(manifestAfterImport),
      },
    },
  ],
});
changes.approve(change.id);
changes.apply(change.id);
const queried = new MaterialAuthoringService(root).query({ path });
assert.equal(
  queried.material.baseColorTexture?.resourceId,
  imported.importedAssetId,
);
changes.rollback(change.id);
assert.equal(readFileSync(manifestPath, 'utf8'), manifestAfterImport);
changes.rollback(selected.importChangeSetId!);
assert.equal(readFileSync(manifestPath, 'utf8'), baseline);
const report = {
  result: 'passed',
  requests,
  samePngHash: pngHash,
  adapter: 'openai',
  model: 'gpt-image-2',
  approvalBeforeRequest: true,
  reviewBeforeImport: true,
  materialBinding: true,
  reverseTransactionRollback: true,
  network: 'injected HTTP fixture only',
  paidProvider: false,
  copilotAuthorship: false,
  nativeGpu: false,
  evidence,
};
writeFileSync(join(evidence, 'summary.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
