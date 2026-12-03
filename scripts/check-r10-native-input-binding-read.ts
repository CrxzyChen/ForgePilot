import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { readNativePhysicalActions } from '../studio/runtime-host/native-physical-actions.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-input-binding-read-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
mkdirSync(join(out, 'input'));
const files = [
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-native-input-binding-read.ts',
  'scripts/check-r10-native-studio-save-control.ts',
  'docs/testing/R10-NATIVE-INPUT-BINDING-READ-v1.json',
  'target/debug/game-runtime.exe',
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
let status = 'FAIL',
  failure: string | undefined;
try {
  for (let repetition = 0; repetition < 3; repetition++) {
    const type = (id: string) =>
      ({
        'input:n': 'number',
        'input:b': 'boolean',
        'input:s': 'string',
        'input:empty': 'number',
      })[id];
    const load = () => readNativePhysicalActions(out, type);
    const put = (v: unknown) =>
      writeFileSync(join(out, 'input/actions.json'), JSON.stringify(v));
    const valid = {
      actions: [
        { id: 'input:n', bindings: ['ArrowRight'] },
        { id: 'input:b', bindings: ['Space'] },
        { id: 'input:s', bindings: ['KeyA'] },
        { id: 'input:empty', bindings: [] },
      ],
    };
    put(valid);
    assert.deepEqual([...(await load())], ['input:n', 'input:b']);
    writeFileSync(
      join(out, 'input/actions.json'),
      JSON.stringify(valid).padEnd(1024 * 1024, ' '),
    );
    assert.deepEqual([...(await load())], ['input:n', 'input:b']);
    for (const invalid of [
      null,
      {},
      { actions: [null] },
      { actions: [{ id: 'input:missing', bindings: [] }] },
      { actions: [{ id: 'input:n', bindings: [1] }] },
      { actions: Array(257).fill(valid.actions[0]) },
      { actions: [valid.actions[0], valid.actions[0]] },
    ]) {
      put(invalid);
      await assert.rejects(
        load(),
        (e: any) => e.code === 'NATIVE_PLAYER_INPUT_DECLARATION',
      );
    }
    for (const text of ['', '{', ' '.repeat(1024 * 1024 + 1)]) {
      writeFileSync(join(out, 'input/actions.json'), text);
      await assert.rejects(
        load(),
        (e: any) => e.code === 'NATIVE_PLAYER_INPUT_DECLARATION',
      );
    }
  }
  const check = spawnSync(
    process.execPath,
    ['scripts/check-r10-native-studio-save-control.ts'],
    { encoding: 'utf8', windowsHide: true, timeout: 180000 },
  );
  writeFileSync(
    join(out, 'save-control.log'),
    `${check.stdout}\n${check.stderr}`,
  );
  assert.equal(check.status, 0, check.stderr);
  assert.deepEqual(fingerprint(), hashes);
  status = 'PASS';
} catch (error) {
  failure = String(error);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    { status, qualification: 'NOT_RUN', repetitions: 3, hashes, failure },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output: out, failure }));
assert.equal(status, 'PASS', failure);
