import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { setImmediate as turn } from 'node:timers/promises';
import { subscribeRuntimePublications } from '../studio/workspace/runtime-publication-subscription.ts';
import type { RuntimePublication } from '../studio/workspace/native-runtime-publication.ts';

const base = resolve('artifacts/r10-publication-refresh-ownership-v2');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const reference =
  'artifacts/r10-native-input-publication-v2/run-mWfBBa/stream.json';
const stream = JSON.parse(
  readFileSync(reference, 'utf8'),
) as RuntimePublication[];
const full = stream[0]!,
  reuse = stream[1]!;
assert.equal(full.render.kind, 'replace');
assert.equal(reuse.render.kind, 'reuse');
const invalid = structuredClone(reuse);
if (invalid.render.kind === 'reuse') invalid.render.baseSequence = -1;
const files = [
  reference,
  'studio/workspace/runtime-publication-subscription.ts',
  'studio/workspace/native-runtime-publication.ts',
  'scripts/check-r10-publication-refresh-liveness.ts',
  'docs/testing/R10-PUBLICATION-REFRESH-OWNERSHIP-v1.json',
  'docs/testing/R10-PUBLICATION-REFRESH-OWNERSHIP-v2.json',
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint(),
  rows = [];
let status = 'FAIL',
  error: string | undefined;
try {
  for (let repetition = 0; repetition < 3; repetition++) {
    let receive!: (update: RuntimePublication) => void;
    let published = 0,
      removed = 0;
    const requests: Array<{
      resolve: () => void;
      reject: (error: Error) => void;
    }> = [];
    const unsubscribe = subscribeRuntimePublications(
      (listener) => {
        receive = listener;
        return () => {
          removed++;
        };
      },
      () =>
        new Promise<void>((resolve, reject) =>
          requests.push({ resolve, reject }),
        ),
      () => {
        published++;
      },
    );
    try {
      assert.equal(requests.length, 1);
      receive(full);
      receive(invalid);
      receive(invalid);
      assert.equal(
        requests.length,
        1,
        'Replacement released in-flight refresh ownership',
      );
      requests[0]!.resolve();
      await turn();
      assert.equal(
        requests.length,
        2,
        'Recovery was lost while acknowledgement was pending',
      );
      requests[1]!.reject(Error('controlled refresh failure'));
      await turn();
      assert.equal(requests.length, 2, 'Rejection alone must not spin retries');
      receive(invalid);
      assert.equal(requests.length, 3);
      receive(invalid);
      receive(full);
      receive(reuse);
      assert.equal(published, 3);
      requests[2]!.resolve();
      await turn();
      assert.equal(
        requests.length,
        3,
        'Recovered baseline must cancel deferred refresh',
      );
      receive(invalid);
      receive(invalid);
      assert.equal(requests.length, 4);
      unsubscribe();
      requests[3]!.resolve();
      await turn();
      receive(invalid);
      receive(full);
      assert.equal(requests.length, 4);
      assert.equal(published, 3);
      assert.equal(removed, 1);
      rows.push({
        repetition,
        refreshRequests: requests.length,
        published,
        removed,
      });
    } finally {
      for (const request of requests) request.resolve();
      await turn();
    }
  }
  assert.deepEqual(fingerprint(), hashes);
  status = 'PASS';
} catch (failure) {
  error = String(failure);
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    { status, qualification: 'NOT_RUN', hashes, rows, error },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output: out, error }));
process.exitCode = status === 'PASS' ? 0 : 1;
