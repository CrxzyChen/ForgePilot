import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { equalParsedJson } from './r10/equal-parsed-json.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
const parse = (s: string): unknown => JSON.parse(s);
let seed = 7;
const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
function value(depth: number): unknown {
  switch (random() % (depth ? 6 : 4)) {
    case 0:
      return null;
    case 1:
      return Boolean(random() % 2);
    case 2:
      return (random() % 10000) / 100;
    case 3:
      return `中文🙂-${random()}`;
    case 4:
      return Array.from({ length: random() % 5 }, () => value(depth - 1));
    default:
      return Object.fromEntries(
        Array.from({ length: random() % 5 }, (_, i) => [
          `key-${i}`,
          value(depth - 1),
        ]),
      );
  }
}
const pairs: Array<[unknown, unknown]> = [
  [parse('{"x":1,"y":2}'), parse('{"y":2,"x":1}')],
  [parse('{"__proto__":{"x":1}}'), parse('{"__proto__":{"x":2}}')],
  [parse('-0'), parse('0')],
  [parse('-0'), parse('-0')],
  [[], {}],
  [
    [1, 2],
    [2, 1],
  ],
  [{ x: null }, {}],
  [{ x: 1 }, { x: 1, y: 2 }],
  [{ nested: [1, { x: 'a' }] }, { nested: [1, { x: 'b' }] }],
];
for (let i = 0; i < 1000; i++) {
  const original = parse(JSON.stringify(value(5)));
  pairs.push(
    [original, parse(JSON.stringify(original))],
    [original, parse(JSON.stringify(value(5)))],
  );
}
for (const [a, b] of pairs)
  assert.equal(equalParsedJson(a, b), isDeepStrictEqual(a, b));
const originalKeys = Object.keys,
  originalEntries = Object.entries,
  originalValues = Object.values,
  originalOwnKeys = Reflect.ownKeys;
const forbidden = () => {
  throw Error('Temporary key enumeration');
};
try {
  Object.keys = forbidden;
  Object.entries = forbidden;
  Object.values = forbidden;
  Reflect.ownKeys = forbidden;
  for (const [a, b] of pairs) equalParsedJson(a, b);
} finally {
  Object.keys = originalKeys;
  Object.entries = originalEntries;
  Object.values = originalValues;
  Reflect.ownKeys = originalOwnKeys;
}
const files = [
  'scripts/r10/equal-parsed-json.ts',
  'scripts/check-r10-native-checkpoint-comparison.ts',
  'docs/testing/R10-NATIVE-CHECKPOINT-COMPARISON-v1.json',
];
const base = resolve('artifacts/r10-native-checkpoint-comparison-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const host = await NativeSessionHost.open(project, binary, {
  observe: true,
  componentObservation: 'presentation-components/1',
});
try {
  assert.equal(
    (await host.advance(Array.from({ length: 8 }, () => []))).failure,
    null,
  );
  const saved = await host.checkpoint();
  await host.restore(saved);
  const restored = await host.checkpoint();
  assert.deepEqual(restored, saved);
  assert.equal(equalParsedJson(restored, saved), true);
  const typed = restored as {
    components: Array<[unknown, { value: { updates: number } }]>;
  };
  for (const index of [0, 255, 511]) {
    typed.components[index]![1].value.updates++;
    assert.equal(equalParsedJson(restored, saved), false);
    assert.equal(isDeepStrictEqual(restored, saved), false);
    typed.components[index]![1].value.updates--;
  }
  assert.equal(equalParsedJson(restored, saved), true);
} finally {
  await host.close();
  await NativeSessionHost.shutdownIdleWorkers();
}
files.push(
  binary,
  'scripts/r10/native-access-fixture.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/runtime-host/native-host-reply.ts',
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      pairs: pairs.length,
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS parsed checkpoint comparison:', output);
