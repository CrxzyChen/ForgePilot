import { isMarkedAsUntransferable } from 'node:worker_threads';

/** Host-internal handoff of an exclusively owned private child-pipe chunk.
 * The caller must have no other consumers and must relinquish the input view.
 * Full extent does not establish ownership for arbitrary caller buffers. */
export function takeNativePipeChunk(chunk: Buffer): Uint8Array<ArrayBuffer> {
  const storage = chunk.buffer;
  if (
    storage instanceof ArrayBuffer &&
    !storage.resizable &&
    chunk.byteOffset === 0 &&
    chunk.byteLength === storage.byteLength &&
    !isMarkedAsUntransferable(storage)
  ) {
    return new Uint8Array(storage);
  }
  // Pool slabs, slices and shared/resizable storage are not exclusive payloads.
  return Uint8Array.from(chunk);
}
