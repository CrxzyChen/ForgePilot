import assert from 'node:assert/strict';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';
import { ModelDocumentError } from '../studio/contracts/model-error.ts';

const JSON_TYPE = 0x4e4f534a,
  BIN_TYPE = 0x004e4942;
function chunk(type: number, bytes: Buffer) {
  const result = Buffer.alloc(
    8 + Math.ceil(bytes.length / 4) * 4,
    type === JSON_TYPE ? 32 : 0,
  );
  result.writeUInt32LE(result.length - 8, 0);
  result.writeUInt32LE(type, 4);
  bytes.copy(result, 8);
  return result;
}
function glb(chunks: Buffer[]) {
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(
    12 + chunks.reduce((sum, chunk) => sum + chunk.length, 0),
    8,
  );
  return Buffer.concat([header, ...chunks]);
}
const json = chunk(
  JSON_TYPE,
  Buffer.from('{"asset":{"version":"2.0"},"extras":{"name":"箱子"}}'),
);
const binary = chunk(BIN_TYPE, Buffer.from([1, 2, 3]));
const source = glb([json, binary]);
assert.deepEqual(readGlbContainer(source).document.extras, { name: '箱子' });
assert.deepEqual(Array.from(readGlbContainer(source).binary!), [1, 2, 3, 0]);
assert.equal(readGlbContainer(glb([json])).binary, null);
assert.deepEqual(
  readGlbContainer(glb([json, binary, chunk(123, Buffer.alloc(4))]))
    .ignoredChunkTypes,
  [123],
);
const backed = Buffer.concat([Buffer.alloc(7), source, Buffer.alloc(3)]);
assert.deepEqual(
  readGlbContainer(backed.subarray(7, -3)).document,
  readGlbContainer(source).document,
);
function rejects(bytes: Uint8Array) {
  assert.throws(
    () => readGlbContainer(bytes),
    (error: unknown) =>
      error instanceof ModelDocumentError &&
      error.diagnostic.code === 'MODEL_GLB_CONTAINER_INVALID',
  );
}
for (let length = 0; length < source.length; length++)
  rejects(source.subarray(0, length));
for (const at of [0, 4, 8, 12]) {
  const bad = Buffer.from(source);
  bad.writeUInt32LE(0xffffffff, at);
  rejects(bad);
}
rejects(glb([binary, json]));
rejects(glb([json, json]));
rejects(glb([json, binary, binary]));
rejects(glb([json, chunk(123, Buffer.alloc(4)), binary]));
rejects(glb([chunk(JSON_TYPE, Buffer.from([0xc0, 0xaf]))]));
rejects(glb([chunk(JSON_TYPE, Buffer.from('null'))]));
rejects(glb([chunk(JSON_TYPE, Buffer.from('{'))]));
rejects(
  glb([
    chunk(
      JSON_TYPE,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{}')]),
    ),
  ]),
);
rejects(
  glb([
    chunk(
      JSON_TYPE,
      Buffer.from('{"extras":' + '['.repeat(129) + '0' + ']'.repeat(129) + '}'),
    ),
  ]),
);
rejects(
  glb([
    json,
    ...Array.from({ length: 256 }, () => chunk(123, Buffer.alloc(0))),
  ]),
);
rejects(new Uint8Array(128 * 1024 * 1024 + 1));
console.log(
  'PASS GLB container bounds, UTF-8, alignment, order, duplicates, subarray offsets and unknown chunk handling. No mesh/import/runtime acceptance claimed.',
);
