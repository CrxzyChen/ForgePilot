import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

// Read only the original prop's public source, ChangeSets and displayed terminal receipts.
// Do not inspect credential stores, encrypted rollouts or private model reasoning.
const root = resolve('work/r7-toolchain/signal-lantern');
const json = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const hash = (path: string) =>
  createHash('sha256')
    .update(readFileSync(join(root, path)))
    .digest('hex');
const changes = readdirSync(join(root, '.aigame/local/changes'))
  .filter((file) => file.endsWith('.json'))
  .map((file) => json(`.aigame/local/changes/${file}`));
const ids = [
  'changeset:cf814d30-155c-42a2-8895-9e08908564ba',
  'changeset:d0d14197-8e32-45df-8130-7a7261ae5ec8',
  'changeset:eeb2c8a4-5807-4579-b8ed-9119b3bd55ea',
];
let previous: string | null = null;
for (const id of ids) {
  const change = changes.find((row) => row.id === id);
  assert(change);
  assert.equal(change.status, 'applied');
  assert.equal(change.approval.authority.kind, 'project-policy');
  const model = change.files.find(
    (file: { path: string }) =>
      file.path === 'models/signal-lantern.model.json',
  );
  assert.equal(model.beforeHash, previous);
  previous = model.afterHash;
}
assert.equal(hash('models/signal-lantern.model.json'), previous);
const geometryTerminal = json(
  '.aigame/local/r7-authoring/revision-1-terminal.json',
);
const uvTerminal = json('.aigame/local/r7-native/uv-retry-1-terminal.json');
const runtimeTerminal = json(
  '.aigame/local/r7-native/runtime-pixels-1-terminal.json',
);
const initialTerminal = json('.aigame/local/r7-authoring/terminal.json');
const bindingTerminal = json(
  '.aigame/local/r7-native/texture-bind-1-terminal.json',
);
for (const receipt of [
  initialTerminal,
  geometryTerminal,
  uvTerminal,
  bindingTerminal,
  runtimeTerminal,
]) {
  assert.equal(receipt.threadId, '01a08f0e-6968-7511-b507-6014b6a3e7ac');
  assert.equal(receipt.turn.status, 'completed');
  assert(receipt.turn.activities.length > 0);
}
const completedTool = (receipt: typeof initialTerminal, name: string) =>
  assert(
    receipt.turn.activities.some((row: string) =>
      row.includes(`ai-game-engine/${name} (completed)`),
    ),
    name,
  );
for (const tool of [
  'capabilities.list',
  'model.describe',
  'project.read_file',
  'model.preview',
  'change.propose',
])
  completedTool(initialTerminal, tool);
for (const tool of [
  'model.query',
  'model.observe',
  'model.preview',
  'change.propose',
])
  completedTool(geometryTerminal, tool);
for (const tool of ['model.query', 'model.observe', 'change.apply'])
  completedTool(uvTerminal, tool);
const views = ['front', 'side', 'perspective', 'back', 'left-perspective'];
for (const folder of ['r7-prop-observation', 'r7-prop-observation-r1']) {
  const observation = json(`.aigame/local/${folder}/result.json`);
  assert.deepEqual(
    observation.observation.images.map((image: { view: string }) => image.view),
    views,
  );
  for (const image of observation.observation.images)
    assert.equal(
      hash(`.aigame/local/${folder}/${image.view}.png`),
      image.sha256,
    );
}
for (const id of [
  'e4c34c3f-c788-459a-9b73-fa1ad41c689d',
  '7480607b-1790-4ce0-8e8b-5d37c55c34c4',
  '770f6d26-e77a-4ff1-97f4-069d4aa39b5d',
  'f55800e2-9f28-4ce3-83ec-f685a87c02be',
  '4c435057-e145-46ba-8658-c6dc71018f64',
]) {
  const change = changes.find((row) => row.id === `changeset:${id}`);
  assert.equal(change.status, 'applied');
  assert.equal(change.approval.authority.kind, 'project-policy');
  assert(bindingTerminal.turn.text.includes(id));
}
const manifest = json('assets/asset-manifest.json');
for (const asset of manifest.assets)
  assert.equal(hash(asset.path), asset.sha256);
const image = manifest.assets.find(
  (asset: { kind: string }) => asset.kind === 'image',
);
assert.equal(image.source.type, 'generated');
assert.equal(image.source.modelId, 'gpt-image-2');
assert.equal(
  image.source.jobId,
  'asset-job:1532f06e-a8b1-4592-82c8-6ace3a378da8',
);
assert.equal(
  image.source.candidateId,
  'candidate:9ad22fa9-607c-4d6e-af8b-0e2a8066d978',
);
assert.equal(image.source.license, 'provider-output');
const imported = changes.find(
  (row) => row.id === 'changeset:41be8800-b840-4177-9a0d-0cd7188e7656',
);
assert.equal(imported.status, 'applied');
assert.equal(imported.approval.authority.kind, 'delegated-review');
const model = manifest.assets.find(
  (asset: { kind: string }) => asset.kind === 'mesh',
);
assert.equal(model.source.sourceHash, previous);
assert.equal(hash(model.provenance), model.provenanceSha256);
assert.equal(json(model.provenance).license, 'unspecified');
const evidence = mkdtempSync(resolve('artifacts/r7-prop-authorship-'));
const report = {
  result: 'passed',
  evidence,
  projectRoot: root,
  scope:
    'recorded authoring/source lineage, not fresh visual or complete delivery acceptance',
  sourceHash: previous,
  geometryUvChangeSets: ids,
  sourceAndAssetHashesMatch: true,
  retainedBeforeAfterViews: 10,
  capabilitiesAndTransactionTrace: 'verified',
  completedObservationTurns: [
    geometryTerminal,
    uvTerminal,
    runtimeTerminal,
  ].map((receipt) => receipt.turn.id),
  generation: {
    provider: image.source.providerId,
    model: image.source.modelId,
    jobId: image.source.jobId,
    candidateId: image.source.candidateId,
    sha256: image.sha256,
  },
  supervisorParticipation:
    'delegated test-media review/import; initial authored proposals applied by host policy',
  modelLicense: 'unspecified',
  publicRedistributionAuthorized: false,
  userFinalAcceptance: false,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
