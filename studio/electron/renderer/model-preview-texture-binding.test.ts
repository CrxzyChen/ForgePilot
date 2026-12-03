import assert from 'node:assert/strict';
import test from 'node:test';
import { modelPreviewTextureBinding } from './model-preview-texture-binding.ts';
import type { MaterialTextureSampler } from '../../contracts/material-source.ts';

const sampler: MaterialTextureSampler = { wrapS: 10497, wrapT: 10497, minFilter: 9987, magFilter: 9729 };
void test('editable preview retains separate sampler and color-space GPU bindings for one image', () => {
  const color = { resourceId: 'image:shared', sampler };
  const alternate = { ...color, sampler: { ...sampler, wrapS: 33071 as const } };
  const first = modelPreviewTextureBinding(color), next = modelPreviewTextureBinding(alternate);
  assert.notEqual(first.key, next.key);
  assert.deepEqual(first.sampler, sampler);
  assert.deepEqual(next.sampler, alternate.sampler);
  assert.notEqual(first.key, modelPreviewTextureBinding(color, undefined, true).key);
  assert.equal(first.key, modelPreviewTextureBinding(structuredClone(color)).key);
});
void test('recipe sampling overrides imported fallback and legacy defaults stay unchanged', () => {
  const fallback = new Map([['image:shared', { ...sampler, minFilter: 9729 as const }]]);
  assert.deepEqual(modelPreviewTextureBinding({ resourceId: 'image:shared', sampler }, fallback).sampler, sampler);
  assert.deepEqual(modelPreviewTextureBinding({ resourceId: 'image:shared' }, fallback).sampler, fallback.get('image:shared'));
  assert.deepEqual(modelPreviewTextureBinding({ resourceId: 'image:shared' }), { key: 'image:shared', sampler: undefined });
  assert.equal(modelPreviewTextureBinding(undefined).key, '');
});
