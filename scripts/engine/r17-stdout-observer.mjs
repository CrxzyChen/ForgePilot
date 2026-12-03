import { appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
const path = process.env.R17_STDOUT_OBSERVER;
if (!path) throw Error('Missing owned stdout observer destination');
const original = process.stdout.write.bind(process.stdout);
let next = 0, pendingBytes = 0, pendingFrames = 0;
const record = row => appendFileSync(path, JSON.stringify(row) + '\n');
record({ event: 'stream', constructor: process.stdout.constructor.name, writableHighWaterMark: process.stdout.writableHighWaterMark, node: process.version, platform: process.platform });
process.stdout.write = function (chunk, encoding, callback) {
  if (typeof encoding === 'function') { callback = encoding; encoding = undefined; }
  const bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk, encoding) : chunk.byteLength;
  const id = ++next; pendingBytes += bytes; pendingFrames++;
  const started = performance.now();
  record({ event: 'submit', id, bytes, pendingBytes, pendingFrames, writableLength: process.stdout.writableLength, atMs: started });
  const returned = original(chunk, encoding, error => {
    pendingBytes -= bytes; pendingFrames--;
    record({ event: 'callback', id, errorCode: error?.code, error: !!error, pendingBytes, pendingFrames, writableLength: process.stdout.writableLength, atMs: performance.now() });
    callback?.(error);
  });
  record({ event: 'return', id, returned, pendingBytes, pendingFrames, writableLength: process.stdout.writableLength, atMs: performance.now(), callElapsedMs: performance.now() - started });
  return returned;
};
