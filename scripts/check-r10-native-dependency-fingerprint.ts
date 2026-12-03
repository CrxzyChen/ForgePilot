import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeDefinitionWork, prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';

const base = resolve('artifacts/r10-native-dependency-fingerprint-v1');
fs.mkdirSync(base, { recursive: true });
const output = fs.mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
const paths = createNativeAccessFixture(root);
const bytes = paths.reduce(
  (sum, path) => sum + fs.statSync(join(root, path)).size,
  0,
);
const definition = prepareNativeSessionDefinition(root);
const before = nativeDefinitionWork();
const originals = {
  readFileSync: fs.readFileSync,
  openSync: fs.openSync,
  closeSync: fs.closeSync,
  readSync: fs.readSync,
};
let fullReads = 0,
  largestBuffer = 0;
const descriptors = new Set<number>();
let failRead = false;
try {
  fs.readFileSync = ((...args: Parameters<typeof fs.readFileSync>) => {
    fullReads++;
    return originals.readFileSync(...args);
  }) as typeof fs.readFileSync;
  fs.openSync = ((...args: Parameters<typeof fs.openSync>) => {
    const fd = originals.openSync(...args);
    descriptors.add(fd);
    return fd;
  }) as typeof fs.openSync;
  fs.closeSync = (fd: number) => {
    try {
      return originals.closeSync(fd);
    } finally {
      descriptors.delete(fd);
    }
  };
  fs.readSync = ((...args: unknown[]) => {
    const buffer = args[1];
    if (ArrayBuffer.isView(buffer))
      largestBuffer = Math.max(largestBuffer, buffer.byteLength);
    if (failRead) throw Error('Injected fingerprint I/O failure');
    return Reflect.apply(originals.readSync, fs, args);
  }) as typeof fs.readSync;
  syncBuiltinESMExports();
  for (let i = 0; i < 100; i++)
    assert.equal(prepareNativeSessionDefinition(root), definition);
  assert.equal(fullReads, 0);
  assert.equal(largestBuffer, 65536);
  assert.equal(descriptors.size, 0);
  const after = nativeDefinitionWork();
  assert.equal(
    after.dependencyReads - before.dependencyReads,
    paths.length * 2 * 100,
  );
  assert.equal(
    after.fingerprintBytes - before.fingerprintBytes,
    bytes * 2 * 100,
  );
  assert.equal(after.fingerprintScratchBytes, 65536);
  failRead = true;
  assert.throws(
    () => prepareNativeSessionDefinition(root),
    /Injected fingerprint I\/O failure/,
  );
  assert.equal(
    descriptors.size,
    0,
    'Every opened descriptor closes after failure',
  );
} finally {
  Object.assign(fs, originals);
  syncBuiltinESMExports();
}
const recovered = prepareNativeSessionDefinition(root);
assert.deepEqual(recovered, definition);
const files = [
  'studio/compiler/native-project-loader.ts',
  'studio/compiler/native-definition-cache.ts',
  'scripts/check-r10-native-dependency-fingerprint.ts',
  'scripts/r10/native-access-fixture.ts',
  'docs/testing/R10-NATIVE-DEPENDENCY-FINGERPRINT-v1.json',
];
fs.writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      objects: 512,
      active: 256,
      reuses: 100,
      fullFileReadsOnReuse: fullReads,
      largestReadBuffer: largestBuffer,
      bytesHashedOnReuse: bytes * 2 * 100,
      closedDescriptorsAfterError: descriptors.size,
      work: nativeDefinitionWork(),
      hashes: Object.fromEntries(
        files.map((path) => [
          path,
          createHash('sha256').update(fs.readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log('PASS bounded dependency fingerprint', output);
