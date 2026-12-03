import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PlayerSaveStore } from '../studio/runtime-host/player-save-store.ts';
const root = mkdtempSync(resolve('artifacts/player-save-store-'));
const saves = join(root, 'saves');
const store = new PlayerSaveStore(saves, 'game:reconnect');
assert.deepEqual(store.read('campaign'), { status: 'missing' });
const data = {
  companions: [{ id: 'friend:white', alive: false }],
  medicine: 17,
  cleared: ['encounter:bridge'],
  transit: 80,
};
store.write('campaign', 1, data);
assert.deepEqual(
  new PlayerSaveStore(saves, 'game:reconnect').read('campaign'),
  {
    status: 'loaded',
    dataVersion: 1,
    data,
    sha256: store.write('campaign', 1, data).sha256,
  },
);
const path = join(saves, 'campaign.json');
const original = readFileSync(path, 'utf8');
for (const bad of [
  NaN,
  undefined,
  { value: Infinity },
  'x'.repeat(4 * 1024 * 1024),
]) {
  assert.throws(() => store.write('campaign', 1, bad));
  assert.equal(readFileSync(path, 'utf8'), original);
}
assert.throws(() => store.read('../campaign'), { code: 'SAVE_SLOT_INVALID' });
assert.throws(() => new PlayerSaveStore(saves, 'game:other').read('campaign'), {
  code: 'SAVE_GAME_MISMATCH',
});
const corrupt = JSON.parse(original);
corrupt.payload = '{"medicine":999999}';
writeFileSync(path, JSON.stringify(corrupt));
assert.throws(() => store.read('campaign'), { code: 'SAVE_CORRUPT' });
writeFileSync(path, original.slice(0, 20));
assert.throws(() => store.read('campaign'), { code: 'SAVE_CORRUPT' });
store.write('campaign', 2, data);
assert.equal(store.read('campaign').status, 'loaded');
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      checks: [
        'reopen',
        'permadeath-and-stock',
        'atomic-rejection-preserves-old',
        'slot-boundary',
        'game-identity',
        'corruption',
        'versioned-replacement',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS player save storage boundary:', root);
