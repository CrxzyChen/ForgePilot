import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';

// Supervisor-only, exact-candidate execution of the user's delegated test-media
// review. Not exposed through MCP, not a reusable grant in game project files.
const root = resolve('work/r7-toolchain/signal-lantern');
const jobId = 'asset-job:1532f06e-a8b1-4592-82c8-6ace3a378da8';
const candidateId = 'candidate:9ad22fa9-607c-4d6e-af8b-0e2a8066d978';
const expectedHash =
  'fb6d24a4d5e8ffd1306b19867099f58ee14af4ca7a5f8240473db398f60f21b8';
const evidencePath = join(
  root,
  '.aigame/local/r7-native/texture-delegated-import.json',
);
assert(
  !existsSync(evidencePath),
  'Inspect existing import; do not duplicate it.',
);
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const registry = new StudioCommandRegistry({
  projectRoot: root,
  kernelCliPath,
});
let grant: { id: string; hash: string } | null = null;
const changes = new StudioChangeSetService({
  projectRoot: root,
  kernelCliPath,
  registry,
  authorizeDelegatedReview: (change) =>
    grant?.id === change.id && grant.hash === change.proposalHash
      ? `delegated-review:r7-lantern:${expectedHash}`
      : null,
});
const broker = new StudioAssetJobBroker({
  projectRoot: root,
  registry,
  changes,
});
const job = broker.list().find((j) => j.id === jobId)!;
assert(job && job.status === 'awaitingReview');
assert.equal(job.attempts, 1);
assert.equal(job.providerId, 'openai');
assert.equal(job.modelId, 'gpt-image-2');
const inspection = broker.inspectCandidate(jobId, candidateId);
assert.equal(inspection.candidate.sha256, expectedHash);
assert.equal(inspection.candidate.recommendation?.recommended, true);
const review = JSON.parse(
  readFileSync(
    join(root, '.aigame/local/r7-native/texture-review-pixels-1-terminal.json'),
    'utf8',
  ),
);
assert.equal(review.turn.id, '01a08f3c-9cc5-7d61-8aa8-0420b7057cc3');
assert.equal(review.turn.status, 'completed');
const png = Buffer.from(inspection.image!.data, 'base64');
assert.equal(createHash('sha256').update(png).digest('hex'), expectedHash);
const selected = await broker.select(jobId, candidateId, 'configured-policy', {
  reason:
    'User-delegated test-media review by supervisor AI, corroborated by native Copilot pixel review. Suitable for a material-binding trial, not final human acceptance. Golden-orange drift and powdery grain require bound-model checks.',
  sourceHashes: [
    '80ac13d82f165afb0404bbc34627ce239325493a270bd472932bf9ba86eba073',
  ],
  restrictions: [
    'R7 original prop test; final bound appearance not yet accepted; no external publication authorized by this review.',
  ],
});
const proposal = changes.read(selected.importChangeSetId!);
assert.equal(proposal.operations.length, 1);
const operation = proposal.operations[0]!;
assert.equal(operation.command, 'asset.generated.import');
assert.equal(operation.input.expectedSha256, expectedHash);
const provenance = operation.input.provenance as Record<string, unknown>;
assert.equal(provenance.candidateId, candidateId);
assert.equal(provenance.reviewedBy, 'configured-policy');
assert(proposal.files.length > 0);
assert(
  proposal.files.every(
    (f) =>
      f.path.startsWith('assets/') &&
      f.afterHash &&
      !f.path.split('/').includes('..'),
  ),
);
grant = { id: proposal.id, hash: proposal.proposalHash };
changes.approveByDelegatedReview(proposal.id, proposal.proposalHash);
const applied = changes.apply(proposal.id);
grant = null;
assert.equal(applied.status, 'applied');
const imported = broker.list().find((j) => j.id === jobId)!;
assert.equal(imported.status, 'imported');
assert(imported.importedAssetId);
const report = {
  jobId,
  candidateId,
  sha256: expectedHash,
  resourceId: imported.importedAssetId,
  changeSetId: applied.id,
  proposalHash: applied.proposalHash,
  authority: applied.approval?.authority,
  humanManuallyReviewed: false,
  supervisorDelegatedReview: true,
  materialBound: false,
};
writeFileSync(evidencePath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
