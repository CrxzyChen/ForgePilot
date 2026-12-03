import { ModelDocumentError } from '../contracts/model-error.ts';
import { readStaticGltfJson } from './model-gltf-json.ts';

const LIMITS = Object.freeze({
  bytes: 128 * 1024 * 1024,
  jsonBytes: 16 * 1024 * 1024,
  chunks: 256,
  depth: 128,
});
function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_GLB_CONTAINER_INVALID',
    '/source',
    message,
  );
}

/** Internal byte adapter only. No IO, mesh decoding, publication or glTF conformance claim. */
export function readGlbContainer(bytes: Uint8Array): {
  document: Record<string, unknown>;
  binary: Uint8Array | null;
  ignoredChunkTypes: number[];
} {
  if (bytes.byteLength > LIMITS.bytes)
    fail('GLB exceeds the 128 MiB source budget.');
  if (bytes.byteLength < 20) fail('Truncated GLB header or JSON chunk.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) fail('Expected GLB magic.');
  if (view.getUint32(4, true) !== 2)
    fail('Only GLB container version 2 is supported.');
  if (view.getUint32(8, true) !== bytes.byteLength)
    fail('GLB declared length does not match input.');
  let offset = 12,
    count = 0;
  let document: Record<string, unknown> | null = null;
  let binary: Uint8Array | null = null;
  const ignoredChunkTypes: number[] = [];
  while (offset < bytes.byteLength) {
    if (++count > LIMITS.chunks) fail('GLB exceeds the 256 chunk budget.');
    if (bytes.byteLength - offset < 8) fail('Truncated chunk header.');
    const length = view.getUint32(offset, true),
      type = view.getUint32(offset + 4, true);
    offset += 8;
    if (length % 4 || length > bytes.byteLength - offset)
      fail('Misaligned or truncated chunk data.');
    if (count === 1 && type !== 0x4e4f534a)
      fail('JSON must be the first chunk.');
    const data = bytes.subarray(offset, offset + length);
    if (type === 0x4e4f534a) {
      if (count !== 1 || !length || length > LIMITS.jsonBytes)
        fail('Duplicate, empty or oversized JSON chunk.');
      document = readStaticGltfJson(data, fail);
    } else if (type === 0x004e4942) {
      if (count !== 2 || binary !== null)
        fail('BIN must occur once, as the second chunk.');
      binary = data;
    } else ignoredChunkTypes.push(type);
    offset += length;
  }
  if (!document) fail('Missing JSON chunk.');
  return { document, binary, ignoredChunkTypes };
}
