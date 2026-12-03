import type { SceneObjectDocument, SceneComponentDocument } from '../studio/contracts/scene-documents.ts';
import type { AnimationSocketBinding } from '../studio/animation/animation-socket-binding.ts';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p49-socket-scene-')),
  root = join(evidence, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const scene = JSON.parse(
  readFileSync(join(root, 'project.aigame.json'), 'utf8'),
).entry.scene;
const path = join(root, scene),
  document = JSON.parse(readFileSync(path, 'utf8'));
const follower = document.objects.find((o: SceneObjectDocument) =>
  o.components.some((c: SceneComponentDocument) => c.data.socketBinding),
);
const mesh = follower.components.find(
  (c: SceneComponentDocument) => c.data.socketBinding,
);
const socketBinding = mesh.data.socketBinding as AnimationSocketBinding;
delete mesh.data.socketBinding;
writeFileSync(path, JSON.stringify(document));
const before = readFileSync(path, 'utf8');
const input = {
  scene,
  objectId: follower.id,
  componentId: mesh.id,
  socketBinding,
};
type Proposal = { id: string; proposalHash: string };
const propose = () => callImportMcp<Proposal>(root, 'scene.mesh.socket', input);
const apply = (p: Proposal) => callImportMcp(root, 'change.apply', p);
const binding = () =>
  JSON.parse(readFileSync(path, 'utf8'))
    .objects.find((o: SceneObjectDocument) => o.id === follower.id)
    .components.find((c: SceneComponentDocument) => c.id === mesh.id).data
    .socketBinding;
for (const bad of [
  undefined,
  { ...socketBinding, unknown: true },
  { ...socketBinding, ownerObjectId: follower.id },
  { ...socketBinding, socketId: 'socket:missing' },
  { ...socketBinding, sourceHash: '0'.repeat(64) },
  { ...socketBinding, localMatrix: Array(16).fill(0) },
]) {
  callImportMcp(
    root,
    'scene.mesh.socket',
    { ...input, socketBinding: bad },
    { expectError: true },
  );
  assert.equal(readFileSync(path, 'utf8'), before);
}
const stale = propose();
assert.equal(readFileSync(path, 'utf8'), before);
const socketPath = join(root, socketBinding.socketPath),
  socketText = readFileSync(socketPath, 'utf8');
writeFileSync(socketPath, socketText + '\n');
callImportMcp(root, 'change.apply', stale, { expectError: true });
assert.equal(readFileSync(path, 'utf8'), before);
writeFileSync(socketPath, socketText);
const proposal = propose();
apply(proposal);
assert.deepEqual(binding(), socketBinding);
const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: proposal.id,
  expectedProposalHash: proposal.proposalHash,
  summary: 'Restore scene before socket binding',
});
apply(inverse);
assert.equal(readFileSync(path, 'utf8'), before);
apply(propose());
const attached = readFileSync(path, 'utf8');
const detach = callImportMcp<Proposal>(root, 'scene.mesh.socket', {
  ...input,
  socketBinding: null,
});
assert.equal(readFileSync(path, 'utf8'), attached);
apply(detach);
assert.equal(binding(), undefined);
const restore = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: detach.id,
  expectedProposalHash: detach.proposalHash,
  summary: 'Restore attachment',
});
apply(restore);
assert.equal(readFileSync(path, 'utf8'), attached);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({ status: 'PASS', proposal, detach, restore }, null, 2),
);
console.log(
  'PASS socket scene MCP preview, apply-time revision guard, reopen, detach and exact rollback: ' +
    evidence,
);
