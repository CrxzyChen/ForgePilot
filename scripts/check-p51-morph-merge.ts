import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeAnimationImportMorphs, animationMorphAddress } from '../studio/animation/animation-morph-reimport.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { controlFrameMeshHash } from '../studio/model/control-mesh-frames.ts';
import { parseAnimationMorph } from '../studio/animation/animation-morph-parser.ts';
import { linkAnimationMesh } from '../studio/animation/animation-mesh-link.ts';
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const read = (p: string) => readFileSync(join(fixture.root, p), 'utf8'),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
const source = parseAnimationSource(read(fixture.info.animationPath)),
  modelText = read(fixture.info.modelPath),
  metadata = fixture.info.morphResources[0],
  skinId = metadata.skinId;
const mesh = {
  resourceId: fixture.args.resourceId,
  partId: metadata.meshPartId,
  sourceHash: hash(modelText),
  vertexIds: [
    ...linkAnimationMesh(source, skinId, {
      id: fixture.args.resourceId,
      source: modelText,
    }).keys(),
  ],
};
const morph = parseAnimationMorph(read(metadata.path), source, mesh),
  local = structuredClone(morph),
  incoming = structuredClone(morph);
local.tracks[0].keys[1].value = 2;
incoming.targets[0].defaultWeight = 0.6;
const model = parseModelRecipe(modelText),
  part = model.parts.find((p) => p.id === metadata.meshPartId)!;
assert.equal(part.geometry.kind, 'controlMesh');
if (part.geometry.kind !== 'controlMesh')
  throw Error('Fixture must be editable');
part.geometry.mesh.vertices[0].position[0] += 0.25;
// The planar triangle remains in XY; its authored Z normals remain valid.
if (part.geometry.frames)
  part.geometry.frames.meshHash = controlFrameMeshHash(part.geometry.mesh);
const nextModel = JSON.stringify(model, null, 2) + '\n';
const imported = (m: typeof morph) => ({
  source,
  morphs: new Map([[skinId, { targets: m.targets, tracks: m.tracks }]]),
});
const args = {
  importId: fixture.args.importId,
  base: imported(morph),
  incoming: imported(incoming),
  localSource: source,
  finalSource: source,
  baseModel: modelText,
  localModel: modelText,
  incomingModel: nextModel,
  finalModel: nextModel,
  read: () => Buffer.from(JSON.stringify(local)),
};
const baseline = JSON.stringify({ source, morph, local, incoming, model });
const merged = mergeAnimationImportMorphs(args);
assert.deepEqual(merged.conflicts, []);
const result = merged.resources![skinId];
assert.equal(result.meshSourceHash, hash(nextModel));
assert.equal(result.tracks[0].keys[1].value, 2);
assert.equal(result.targets[0].defaultWeight, 0.6);
assert.equal(
  JSON.stringify({ source, morph, local, incoming, model }),
  baseline,
);
const conflict = structuredClone(local);
conflict.targets[0].defaultWeight = 0.9;
assert.equal(
  mergeAnimationImportMorphs({
    ...args,
    read: () => Buffer.from(JSON.stringify(conflict)),
  }).resources,
  null,
);
const removed = mergeAnimationImportMorphs({
  ...args,
  incoming: { source, morphs: new Map() },
});
assert.equal(removed.resources, null);
assert.match(removed.conflicts[0].reason, /removal/);
const missing = mergeAnimationImportMorphs({ ...args, read: () => null });
assert.equal(missing.resources, null);
assert.match(missing.conflicts[0].reason, /missing/);
const newArgs = {
  ...args,
  base: { source, morphs: new Map() },
  read: () => null,
};
const added = mergeAnimationImportMorphs(newArgs);
assert(added.resources?.[skinId]);
assert.equal(added.live[0].hash, null);
assert.equal(
  mergeAnimationImportMorphs({
    ...newArgs,
    read: () => Buffer.from('occupied'),
  }).resources,
  null,
);
const foreign = structuredClone(local);
foreign.id = 'morph-set:foreign';
assert.equal(
  mergeAnimationImportMorphs({
    ...args,
    read: () => Buffer.from(JSON.stringify(foreign)),
  }).resources,
  null,
);
assert.deepEqual(animationMorphAddress(fixture.args.importId, skinId), {
  id: morph.id,
  path: metadata.path,
});
console.log(
  'PASS morph merge: final-model revision rebase, independent edits, precise conflict, addition/missing/removal/ownership guards and immutable inputs.',
);
