import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readNativePreviewObservation, nativePreviewObservationArgs } from './native-preview-observation.ts';

await test('explicit bounded observation keeps ordinary arguments unchanged by default', () => {
  assert.deepEqual(nativePreviewObservationArgs(undefined, 'preview:test'), []);
  const directory = mkdtempSync(join(tmpdir(), 'native-preview-observation-'));
  try {
    const selected = readNativePreviewObservation(JSON.stringify({ version: 'native-game-host-observation/1', frames: 4200, directory }));
    assert(selected && Object.isFrozen(selected));
    const [flag, value] = nativePreviewObservationArgs(selected, 'preview:abc-123');
    assert.equal(flag, '--native-host-observation');
    assert.deepEqual(JSON.parse(value!), { version: 'native-game-host-observation/1', frames: 4200, report: join(directory, 'preview-abc-123.json') });
    for (const frames of [4201, 32768]) {
      const expanded = readNativePreviewObservation(JSON.stringify({ version: 'native-game-host-observation/1', frames, directory }));
      assert(expanded && Object.isFrozen(expanded));
      const [expandedFlag, expandedValue] = nativePreviewObservationArgs(expanded, 'preview:abc-123');
      assert.equal(expandedFlag, '--native-host-observation');
      assert.deepEqual(JSON.parse(expandedValue!), { version: 'native-game-host-observation/1', frames, report: join(directory, 'preview-abc-123.json') });
    }
    assert.throws(() => nativePreviewObservationArgs(selected, 'preview:../escape'), { code: 'NATIVE_PREVIEW_OBSERVATION_CONFIGURATION' });
  } finally { rmdirSync(directory); }
});

await test('invalid explicit observation fails instead of falling back or opening another mode', () => {
  const valid = { version: 'native-game-host-observation/1', frames: 4200, directory: tmpdir() };
  for (const value of ['', 'x'.repeat(4097), '[]', 'null',
    ...[{ ...valid, version: 'unknown' }, { ...valid, frames: 0 }, { ...valid, frames: 32769 },
      { ...valid, frames: 1.5 }, { ...valid, frames: '1' }, { ...valid, directory: 'relative' },
      { ...valid, extra: true }, { ...valid, directory: join(tmpdir(), 'missing-observation-directory', 'child') }].map(value => JSON.stringify(value))]) {
    assert.throws(() => readNativePreviewObservation(value), { code: 'NATIVE_PREVIEW_OBSERVATION_CONFIGURATION' });
  }
});
