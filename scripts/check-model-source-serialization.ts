import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { applyModelOperations } from '../studio/model/model-commands.ts';
import { ModelAuthoringService } from '../studio/model/model-authoring-service.ts';
import {
  buildModelArtifact,
  modelSourceHash,
} from '../studio/model/model-build.ts';
import {
  MODEL_LIMITS,
  parseModelRecipe,
} from '../studio/model/model-recipe.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const baseline = process.argv.includes('--baseline');
const output = resolve(process.argv.at(-1)!);
assert(
  output.endsWith('.json') && !existsSync(output),
  'Use a fresh JSON evidence path.',
);
mkdirSync(dirname(output), { recursive: true });
const small = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:serialization',
  name: 'Serialization',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  parts: [],
  materials: [
    { id: 'material:clay', name: 'Clay', baseColor: [0.6, 0.6, 0.6, 1] },
  ],
};
const n = 48;
const vertices = [],
  edges: Array<{ id: string; vertices: [string, string] }> = [],
  faces = [];
const edgeIds = new Map<string, string>();
const vertex = (x: number, y: number) => `vertex:surface-${x}-${y}`;
for (let y = 0; y <= n; y++)
  for (let x = 0; x <= n; x++)
    vertices.push({ id: vertex(x, y), position: [x / n, y / n, 0] });
function edge(a: string, b: string) {
  const key = [a, b].sort().join('|');
  let id = edgeIds.get(key);
  if (!id) {
    id = `edge:surface-${edges.length}`;
    edgeIds.set(key, id);
    edges.push({ id, vertices: [a, b] });
  }
  return id;
}
for (let y = 0; y < n; y++)
  for (let x = 0; x < n; x++) {
    const ids = [
      vertex(x, y),
      vertex(x + 1, y),
      vertex(x + 1, y + 1),
      vertex(x, y + 1),
    ];
    faces.push({
      id: `face:surface-${x}-${y}`,
      vertices: ids,
      edges: ids.map((a, i) => edge(a, ids[(i + 1) % 4])),
    });
  }
const large = parseModelRecipe(
  JSON.stringify({
    ...small,
    parts: [
      {
        id: 'part:surface',
        name: 'Surface',
        parentId: null,
        materialId: 'material:clay',
        geometry: {
          kind: 'controlMesh',
          mesh: { schemaVersion: '1.0.0', vertices, edges, faces },
          shading: 'smooth',
          subdivision: 0,
        },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  }),
);
const compact = JSON.stringify(large) + '\n';
const pretty = JSON.stringify(large, null, 2) + '\n';
const operations = [{ kind: 'model.rename', name: 'Renamed surface' }];
const record = (value: unknown) =>
  writeFileSync(output, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
if (baseline) {
  const edited = applyModelOperations(compact, operations);
  const recreated = JSON.stringify(parseModelRecipe(edited)) + '\n';
  assert(Buffer.byteLength(pretty) > 1024 * 1024);
  assert(Buffer.byteLength(edited) > Buffer.byteLength(recreated) * 2);
  record({
    status: 'REPRODUCED_LARGE_EDIT_FORMAT_EXPANSION',
    inputBytes: Buffer.byteLength(compact),
    editedBytes: Buffer.byteLength(edited),
    equivalentCompactBytes: Buffer.byteLength(recreated),
    expectedNoReexpansion: false,
    sameModelValues: true,
    nativeGpuCargo: 'NOT_RUN',
  });
} else {
  const {
    serializeModelRecipe,
    compactModelRecipeSource,
    MODEL_READABLE_SOURCE_BYTES,
  } = await import('../studio/model/model-source-serialization.ts');
  const cases: Array<{ id: string; status: 'PASS' | 'FAIL'; error?: string }> =
    [];
  function test(id: string, run: () => void) {
    try {
      run();
      cases.push({ id, status: 'PASS' });
    } catch (error) {
      cases.push({ id, status: 'FAIL', error: String(error) });
    }
  }
  function rejects(code: string, run: () => unknown) {
    assert.throws(
      run,
      (error: unknown) =>
        error instanceof ModelDocumentError && error.diagnostic.code === code,
    );
  }
  test('small-author-save-keeps-existing-readable-bytes', () => {
    const recipe = parseModelRecipe(JSON.stringify(small));
    assert.equal(
      serializeModelRecipe(recipe),
      JSON.stringify(recipe, null, 2) + '\n',
    );
    assert.equal(
      applyModelOperations(JSON.stringify(recipe), [
        { kind: 'model.rename', name: 'Small renamed' },
      ]),
      JSON.stringify({ ...recipe, name: 'Small renamed' }, null, 2) + '\n',
    );
  });
  test('explicit-compaction-preserves-number-string-and-order-tokens', () => {
    const recipe = {
      ...small,
      name: 'two  spaces \\ slash " quote \t\n🙂',
      parameters: [
        { id: 'parameter:zero', value: 0 },
        { id: 'parameter:one', value: 1 },
      ],
    };
    const tokens = (s: string) =>
      s
        .replace(/"value":\s*0/u, '"value":-0')
        .replace(/"value":\s*1/u, '"value":1.000e+0')
        .replace('🙂', '\\ud83d\\ude42');
    const source =
      '\r\n\t ' + tokens(JSON.stringify(recipe, null, 2)) + '\t\r\n';
    const expected = tokens(JSON.stringify(recipe)) + '\n';
    assert.equal(compactModelRecipeSource(source), expected);
    assert.equal(compactModelRecipeSource(expected), expected);
    assert.deepEqual(parseModelRecipe(expected), parseModelRecipe(source));
    assert(Object.is(parseModelRecipe(expected).parameters[0].value, -0));
  });
  test('explicit-compaction-keeps-source-cap-and-invalid-source-rejections', () => {
    const valid = JSON.stringify(small);
    const boundary =
      valid + ' '.repeat(MODEL_LIMITS.sourceBytes - Buffer.byteLength(valid));
    assert.equal(Buffer.byteLength(boundary), MODEL_LIMITS.sourceBytes);
    assert.equal(compactModelRecipeSource(boundary), valid + '\n');
    rejects('MODEL_SOURCE_BUDGET', () =>
      compactModelRecipeSource(boundary + ' '),
    );
    rejects('MODEL_SOURCE_BUDGET', () =>
      compactModelRecipeSource(boundary.slice(0, -1) + 'é'),
    );
    const numeric = JSON.stringify({
      ...small,
      parameters: [{ id: 'parameter:one', value: 1.1 }],
    });
    const exactTokens = numeric.replace(
      '"value":1.1',
      '"value":1.' +
        '0'.repeat(MODEL_LIMITS.sourceBytes - Buffer.byteLength(numeric)) +
        '1',
    );
    assert.equal(Buffer.byteLength(exactTokens), MODEL_LIMITS.sourceBytes);
    assert.equal(compactModelRecipeSource(exactTokens), exactTokens);
    rejects('MODEL_JSON', () =>
      compactModelRecipeSource('{"name": "unterminated'),
    );
    const invalid = JSON.stringify({ ...small, schemaVersion: 'unsupported' });
    let originalCode = '';
    try {
      parseModelRecipe(invalid);
    } catch (error) {
      originalCode = (error as ModelDocumentError).diagnostic.code;
    }
    assert(originalCode);
    rejects(originalCode, () => compactModelRecipeSource(invalid));
  });
  test('large-ordinary-edits-stay-compact-and-geometry-is-identical', () => {
    assert(Buffer.byteLength(pretty) > MODEL_READABLE_SOURCE_BYTES);
    const normalized = serializeModelRecipe(large);
    assert.equal(normalized, compact);
    assert.equal(compactModelRecipeSource(pretty), compact);
    assert.equal(
      serializeModelRecipe(parseModelRecipe(normalized)),
      normalized,
    );
    const original = buildModelArtifact(pretty),
      next = buildModelArtifact(normalized);
    assert.notEqual(original.sourceHash, next.sourceHash);
    assert.equal(original.artifactHash, next.artifactHash);
    assert.deepEqual(original.geometry, next.geometry);
    let edited = normalized;
    for (const name of ['First edit', 'Second edit', 'Third edit']) {
      edited = applyModelOperations(edited, [{ kind: 'model.rename', name }]);
      assert.equal(edited, JSON.stringify({ ...large, name }) + '\n');
      assert(Buffer.byteLength(edited) < Buffer.byteLength(pretty) / 2);
    }
  });
  test('authoring-create-and-edit-share-format-without-writing-before-approval', () => {
    const root = join(dirname(output), 'authoring-fixture');
    assert(!existsSync(root));
    mkdirSync(join(root, 'models'), { recursive: true });
    const service = new ModelAuthoringService(root),
      path = 'models/surface.model.json';
    const created = service.mutate('model.create', {
      path,
      expectedSourceHash: null,
      recipe: large,
    });
    assert.equal(
      created.after.find((row) => row.path === path)?.content,
      compact,
    );
    assert(!existsSync(join(root, path)));
    writeFileSync(join(root, path), compact, { flag: 'wx' });
    const edited = service.mutate('model.edit', {
      path,
      expectedSourceHash: modelSourceHash(compact),
      operations,
    });
    assert.equal(
      edited.before.find((row) => row.path === path)?.content,
      compact,
    );
    assert.equal(
      edited.after.find((row) => row.path === path)?.content,
      applyModelOperations(compact, operations),
    );
    assert.equal(readFileSync(join(root, path), 'utf8'), compact);
    rejects('MODEL_SOURCE_CONFLICT', () =>
      service.mutate('model.edit', {
        path,
        expectedSourceHash: '0'.repeat(64),
        operations,
      }),
    );
  });
  test('serializer-never-admits-output-over-original-source-budget', () => {
    const oversized = { ...large, name: 'x'.repeat(MODEL_LIMITS.sourceBytes) };
    rejects('MODEL_SOURCE_BUDGET', () => serializeModelRecipe(oversized));
    assert.equal(MODEL_LIMITS.sourceBytes, 16_000_000);
  });
  record({
    status: cases.every((row) => row.status === 'PASS') ? 'PASS' : 'FAIL',
    passed: cases.filter((row) => row.status === 'PASS').length,
    failed: cases.filter((row) => row.status === 'FAIL').length,
    cases,
    fixture: {
      compactBytes: Buffer.byteLength(compact),
      prettyBytes: Buffer.byteLength(pretty),
      readableLimit: MODEL_READABLE_SOURCE_BYTES,
      sourceLimit: MODEL_LIMITS.sourceBytes,
    },
    scope:
      'CPU formatting/admission and neutral geometry only; no publication, native/GPU, pixels, whole-project capacity or ordinary host acceptance.',
  });
  if (cases.some((row) => row.status === 'FAIL')) process.exitCode = 1;
}
console.log(output);
