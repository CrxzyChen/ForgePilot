import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareCameraSurface } from './build-camera-surface.ts';

const survey = {
  version: 'camera-surface-clearance/1', scene: 'test:bank', cellMeters: 0.5, firstRow: -2,
  framingDistanceMeters: 5, clearanceMeters: 0.35, maxLiftMeters: 2,
  rows: [[0, 400, '0001'], [0, 401, '02ff']],
};

void test('camera surface is optional, versioned, and detects changes during packaging', () => {
  const root = mkdtempSync(join(tmpdir(), 'camera-surface-'));
  try {
    mkdirSync(join(root, 'build'));
    const path = join(root, 'build', 'camera-surface.json');
    const payload: Record<string, unknown> = {};
    const absent = prepareCameraSurface(root, payload);
    assert.deepEqual(payload, {});
    writeFileSync(path, JSON.stringify(survey));
    assert.throws(absent, /BUILD_REVISION_CONFLICT/u);
    const ready = prepareCameraSurface(root, payload);
    assert.deepEqual(payload.cameraSurface, survey);
    ready();
    for (const patch of [{ version: 'unknown' }, { rows: [[0, 400, 'GG']] },
      { rows: [[0, 400, '00000'], [0, 400, '0000']] }, { extra: true }]) {
      writeFileSync(path, JSON.stringify({ ...survey, ...patch }));
      assert.throws(() => prepareCameraSurface(root, {}), /CAMERA_SURFACE_POLICY_INVALID/u);
    }
    assert.throws(ready, /BUILD_REVISION_CONFLICT/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
