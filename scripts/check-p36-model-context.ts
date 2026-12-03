import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { modelDocumentContext } from '../studio/electron/renderer/model-document-context.ts';

const source = JSON.stringify({
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:context',
  name: 'Context',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  parts: [],
  materials: [
    { id: 'material:default', name: 'Default', baseColor: [1, 1, 1, 1] },
  ],
});
const input = {
  path: 'models/context.model.json',
  source,
  savedSource: source,
  baseHash: 'disk-revision',
  selectedPartIds: ['part:stale'],
};
const result = await modelDocumentContext(input);
assert.equal(result.valid, true);
assert.equal(result.modelId, 'model:context');
assert.deepEqual(result.selectedPartIds, []);
assert.equal(
  result.sourceHash,
  createHash('sha256').update(source).digest('hex'),
);
assert.equal(result.unsaved, false);
assert.equal(result.lastKnownDiskHash, 'disk-revision');
const invalid = await modelDocumentContext({ ...input, source: '{ invalid' });
assert.equal(invalid.valid, false);
assert.equal(invalid.modelId, null);
assert.equal(invalid.unsaved, true);
assert.deepEqual(invalid.selectedPartIds, []);
assert.equal(invalid.referencingScenes, 'not-resolved');
assert.ok(!Object.hasOwn(result, 'source'));
assert.deepEqual(input.selectedPartIds, ['part:stale']);
const withPart = JSON.parse(source);
withPart.parts.push({
  id: 'part:top',
  name: 'Top',
  parentId: null,
  materialId: 'material:default',
  geometry: { kind: 'box', size: [1, 1, 1] },
  transform: {
    translation: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  },
});
const selected = ['part:top', 'part:top', 'part:missing'];
const pending = modelDocumentContext({
  ...input,
  source: JSON.stringify(withPart),
  selectedPartIds: selected,
  externalConflict: true,
});
selected.length = 0;
const partResult = await pending;
assert.deepEqual(partResult.selectedPartIds, ['part:top']);
assert.equal(partResult.externalConflict, true);
assert.equal(partResult.unsaved, true);
const importSource = JSON.stringify({
  schemaVersion: '1.0.0',
  kind: 'imported-mesh',
  importId: 'import:context',
});
const importHash = createHash('sha256').update(importSource).digest('hex');
const importedModel = {
  descriptorHash: importHash,
  modelId: 'model:import-context',
  partIds: ['part:import-body'],
};
const importedInput = {
  path: 'models/imports/context/model.import.json',
  source: importSource,
  savedSource: importSource,
  baseHash: importHash,
  selectedPartIds: ['part:import-body', 'part:absent'],
  importedModel,
};
const imported = await modelDocumentContext(importedInput);
assert.equal(imported.valid, true);
assert.equal(imported.documentType, 'imported-mesh');
assert.equal(imported.modelId, importedModel.modelId);
assert.deepEqual(imported.selectedPartIds, ['part:import-body']);
assert.equal(imported.selectionStatus, 'current');
const staleImport = await modelDocumentContext({
  ...importedInput,
  source: importSource + ' ',
});
assert.equal(staleImport.valid, false);
assert.equal(staleImport.selectionStatus, 'stale-preview');
assert.deepEqual(staleImport.selectedPartIds, []);
const missingImport = await modelDocumentContext({
  ...importedInput,
  importedModel: undefined,
});
assert.equal(missingImport.selectionStatus, 'unavailable');
assert.equal(missingImport.valid, false);
const pendingImport = modelDocumentContext(importedInput);
importedModel.partIds.length = 0;
assert.deepEqual((await pendingImport).selectedPartIds, ['part:import-body']);
console.log(
  'PASS model context: revision hash, dirty source, stale selection, invalid document, no source disclosure',
);
