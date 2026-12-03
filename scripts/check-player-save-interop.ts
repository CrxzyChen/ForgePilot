import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
const evidence = mkdtempSync(resolve('artifacts/player-save-interop-'));
const root = join(evidence, 'saves');
const gameId = 'game:reconnect';
const store = new PlayerSaveStore(root, gameId);
const data = {
  names: ['白石', 'Élodie', '🏹'],
  dead: ['friend:white'],
  medicine: 17,
  transport: { inFlight: 80 },
};
store.write('campaign', 2, data);
function native(requests: unknown[]) {
  const process = spawnSync(resolve('target/debug/player-save-probe.exe'), [], {
    input: JSON.stringify({ root, gameId, requests }),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000,
  });
  assert.equal(process.status, 0, process.stderr);
  return JSON.parse(process.stdout);
}
const read = {
  requestId: 'read:one',
  operation: 'read',
  slot: 'campaign',
  tick: 0,
};
assert.deepEqual(native([read])[0].data, data);
const next = { ...data, medicine: 9 };
assert.equal(
  native([
    {
      requestId: 'write:one',
      operation: 'write',
      slot: 'campaign',
      tick: 1,
      dataVersion: 3,
      data: next,
    },
  ])[0].status,
  'saved',
);
const loaded = store.read('campaign');
assert.equal(loaded.status, 'loaded');
if (loaded.status === 'loaded') {
  assert.deepEqual(loaded.data, next);
  assert.equal(loaded.dataVersion, 3);
}
const path = join(root, 'campaign.json');
const original = readFileSync(path, 'utf8');
assert.equal(
  native([
    {
      requestId: 'write:large',
      operation: 'write',
      slot: 'campaign',
      tick: 2,
      dataVersion: 3,
      data: 'x'.repeat(4 * 1024 * 1024),
    },
  ])[0].code,
  'SAVE_SIZE_LIMIT',
);
assert.equal(readFileSync(path, 'utf8'), original);
const corrupt = JSON.parse(original);
corrupt.payload = '{}';
writeFileSync(path, JSON.stringify(corrupt));
assert.equal(native([read])[0].code, 'SAVE_CORRUPT');
assert.throws(() => store.read('campaign'), { code: 'SAVE_CORRUPT' });
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      checks: [
        'typescript-to-native',
        'native-to-typescript',
        'unicode',
        'atomic-replacement',
        'oversize-preserves-old',
        'shared-corruption-detection',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS Studio / native Player save interoperability:', evidence);
