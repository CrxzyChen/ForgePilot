/// <reference types="node" />
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { MODEL_LIMITS, MODEL_SOURCE_SAFETY_BYTES, modelSourceByteLimit, parseModelRecipe } from '../studio/model/model-recipe.ts';
import { compactModelRecipeSource, serializeModelRecipe } from '../studio/model/model-source-serialization.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const output = mkdtempSync(resolve('artifacts/model-versioned-source-safety-'));
const source = (version: '1.1.0' | '1.2.0') => JSON.stringify({
  schemaVersion: version,
  generatorVersion: version === '1.2.0' ? 'forgepilot-static-3' : 'forgepilot-static-2',
  modelId: 'model:source-safety', name: 'Versioned source safety', units: 'meters',
  coordinateSystem: 'right-handed-y-up', parameters: [], parts: [],
  materials: [{ id: 'material:neutral', name: 'Neutral', baseColor: [0.5, 0.5, 0.5, 1] }],
});
function rejects(code: string, operation: () => unknown) {
  assert.throws(operation, (error: unknown) => error instanceof ModelDocumentError && error.diagnostic.code === code);
}
const cases: string[] = [];
assert.equal(modelSourceByteLimit('1.0.0'), 16_000_000);
assert.equal(modelSourceByteLimit('1.1.0'), 16_000_000);
assert.equal(modelSourceByteLimit('1.2.0'), 128 * 1024 * 1024);
assert.equal(modelSourceByteLimit('unsupported'), MODEL_LIMITS.sourceBytes);
cases.push('explicit-version-boundaries-preserve-legacy');
for (const version of ['1.1.0', '1.2.0'] as const) {
  const original = source(version);
  const expanded = original + ' '.repeat(MODEL_LIMITS.sourceBytes + 1 - Buffer.byteLength(original));
  if (version === '1.1.0') rejects('MODEL_SOURCE_BUDGET', () => parseModelRecipe(expanded));
  else {
    assert.deepEqual(parseModelRecipe(expanded), parseModelRecipe(original));
    assert.equal(compactModelRecipeSource(expanded), original + '\n');
    assert.deepEqual(parseModelRecipe(serializeModelRecipe(parseModelRecipe(expanded))), parseModelRecipe(original));
  }
}
cases.push('same-data-requires-new-version-to-cross-legacy-boundary');
rejects('MODEL_SOURCE_BUDGET', () => parseModelRecipe(' '.repeat(MODEL_SOURCE_SAFETY_BYTES + 1)));
rejects('MODEL_VERSION_UNSUPPORTED', () => parseModelRecipe(source('1.2.0').replace('1.2.0', '99.0.0')));
rejects('MODEL_GENERATOR_UNSUPPORTED', () => parseModelRecipe(source('1.2.0').replace('forgepilot-static-3', 'forgepilot-static-2')));
cases.push('hard-safety-unknown-version-and-generator-rejected');
writeFileSync(join(output, 'result.json'), JSON.stringify({ status: 'PASS', cases,
  scope: 'Versioned authoring parsing/serialization safety; complete character and native residency tested separately.' }, null, 2));
console.log(output);
