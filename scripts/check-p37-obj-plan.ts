import assert from 'node:assert/strict';
import { planGltfImport } from '../studio/model/model-gltf-import-plan.ts';
const bytes = (s: string) => new TextEncoder().encode(s);
const files = new Map([
  [
    'part.obj',
    bytes(
      'mtllib part.mtl\nv 0 0 0\nv 100 0 0\nv 0 0 100\nvn 0 -1 0\nusemtl Painted\nf 1//1 2//1 3//1',
    ),
  ],
  ['part.mtl', bytes('newmtl Painted\nKd .2 .4 .6')],
]);
const input = {
  importId: 'import:obj-test',
  sourcePath: 'part.obj',
  files,
  inspectorExecutable: '',
  objSettings: { metersPerUnit: 0.01, upAxis: 'Z' as const },
};
const result = planGltfImport(input);
const bare = planGltfImport({
  ...input,
  files: new Map([
    [
      'part.obj',
      bytes('v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nf 1//1 2//1 3//1'),
    ],
  ]),
});
assert.ok(bare.document);
assert.deepEqual(bare.report.blockingLimitations, []);
assert.ok(bare.report.conversions.includes('OBJ_DEFAULT_WHITE_MATERIAL'));
assert.ok(result.document);
assert.equal(result.report.format, 'obj');
assert.equal(result.report.triangleCount, 1);
assert.equal(result.report.dependencies.length, 2);
assert.deepEqual(result.report.limitations, []);
assert.ok(result.report.conversions.includes('OBJ_UNIT_SCALE'));
assert.ok(result.report.conversions.includes('OBJ_UP_AXIS'));
assert.deepEqual(planGltfImport(input), result);
const legacy = {
  ...result.identity.mapping!,
  revisionHash: result.report.snapshotHash,
};
const reopenedLegacy = planGltfImport({ ...input, previous: legacy });
assert.deepEqual(reopenedLegacy.document, result.document);
assert.deepEqual(legacy.revisionHash, result.report.snapshotHash);
assert.notEqual(
  reopenedLegacy.identity.mapping!.revisionHash,
  legacy.revisionHash,
);
const resizedInput = {
  ...input,
  previous: result.identity.mapping!,
  objSettings: { metersPerUnit: 0.02, upAxis: 'Z' as const },
};
const resized = planGltfImport(resizedInput);
assert.ok(resized.document);
assert.equal(resized.report.snapshotHash, result.report.snapshotHash);
assert.notEqual(
  resized.identity.mapping!.revisionHash,
  result.identity.mapping!.revisionHash,
);
const editedIds = result.identity
  .mapping!.entries.filter((entry) => entry.kind === 'part')
  .map((entry) => entry.id);
assert.equal(
  planGltfImport({ ...resizedInput, editedIds }).identity.status,
  'conflict',
);
const resolved = planGltfImport({
  ...resizedInput,
  editedIds,
  resolutions: result.identity.mapping!.entries.map((entry) => ({
    previousId: entry.id,
    sourceKey: entry.sourceKey,
  })),
});
assert.ok(resolved.document);
assert.deepEqual(
  resolved.document.nodes.map((node) => node.id),
  result.document.nodes.map((node) => node.id),
);
assert.throws(
  () => planGltfImport({ ...input, objSettings: undefined }),
  /explicit positive unit scale/,
);
assert.throws(
  () =>
    planGltfImport({
      ...input,
      objSettings: { metersPerUnit: 0, upAxis: 'Y' },
    }),
  /unit scale/,
);
const unsupported = new Map(files);
unsupported.set('part.mtl', bytes('newmtl Painted\nKd .2 .4 .6\nNs 100'));
const blocked = planGltfImport({ ...input, files: unsupported });
assert.equal(blocked.document, null);
assert.equal(blocked.report.materialDiagnostics[0].field, 'Ns');
assert.ok(blocked.report.requiresConversion);
const simplified = planGltfImport({
  ...input,
  files: unsupported,
  materialPolicy: 'base-color-only',
});
assert.ok(simplified.document);
assert.equal(simplified.report.limitations.length, 1);
assert.deepEqual(simplified.report.blockingLimitations, []);
assert.ok(simplified.report.conversions.some((value) => value.includes('Ns')));
assert.notEqual(simplified.report.settingsHash, blocked.report.settingsHash);
const transparent = new Map(unsupported);
transparent.set('part.mtl', bytes('newmtl Painted\nKd .2 .4 .6\nd .5'));
assert.equal(
  planGltfImport({
    ...input,
    files: transparent,
    materialPolicy: 'base-color-only',
  }).document,
  null,
);
console.log(
  'OBJ import plan produces stable editable data via shared pipeline; explicit scale/axis and material-loss blocking passed. Public service settings/persistence remain pending.',
);
