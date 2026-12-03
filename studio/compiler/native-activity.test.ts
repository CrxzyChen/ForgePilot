import test from 'node:test';
import assert from 'node:assert/strict';
import { compileNativeActivity } from './native-activity.ts';
const source = {
  version: 'native-activity/1',
  focus: 'fixture:body',
  cells: [{ id: 'cell:a', min: [-2, -2, -2], max: [2, 2, 2] }],
  systems: { 'fixture:local': ['cell:a'] },
};
const compile = (v: unknown, version = 'game-project/10') =>
  compileNativeActivity(
    v,
    version,
    ['fixture:body'],
    [{ id: 'fixture:local' }],
  );
void test('activity admission is explicit, bounded and independent of visual streaming', () => {
  assert.equal(compile(undefined), undefined);
  assert.deepEqual(compile(source), source);
  for (const value of [
    null,
    { ...source, version: 'native-activity/2' },
    { ...source, focus: 'fixture:missing' },
    { ...source, camera: 'camera:main' },
    { ...source, cells: [] },
    { ...source, cells: [...source.cells, ...source.cells] },
    { ...source, cells: Array(257).fill(source.cells[0]) },
    { ...source, systems: {} },
    { ...source, systems: { 'fixture:missing': ['cell:a'] } },
    { ...source, systems: { 'fixture:local': ['cell:missing'] } },
    { ...source, systems: { 'fixture:local': ['cell:a', 'cell:a'] } },
    { ...source, cells: [{ ...source.cells[0], min: [2, -2, -2] }] },
    { ...source, cells: [{ ...source.cells[0], max: [100001, 2, 2] }] },
    { ...source, cells: [{ ...source.cells[0], max: [NaN, 2, 2] }] },
  ])
    assert.throws(
      () => compile(value),
      (e: unknown) => (e as {code?:string}).code === 'NATIVE_ACTIVITY_INVALID',
    );
  assert.throws(() => compile(source, 'game-project/9'));
});
