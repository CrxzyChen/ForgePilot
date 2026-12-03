import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { performance } from 'node:perf_hooks';
const path = process.env.R17_STDOUT_OBSERVER;
if (!path) throw Error('Missing owned stdout observer destination');
const record = row => fs.appendFileSync(path, JSON.stringify(row) + '\n');
let sequence = 0;
function observe(stream, owner) {
  const original = stream.write.bind(stream);
  record({ event: 'stream', owner, constructor: stream.constructor.name, writableHighWaterMark: stream.writableHighWaterMark, node: process.version, platform: process.platform });
  stream.write = function (chunk, encoding, callback) {
    if (typeof encoding === 'function') { callback = encoding; encoding = undefined; }
    const bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk, encoding) : chunk.byteLength;
    const id = ++sequence, started = performance.now();
    record({ event: 'submit', owner, id, bytes, writableLength: stream.writableLength, atMs: started });
    const returned = original(chunk, encoding, error => {
      record({ event: 'callback', owner, id, errorCode: error?.code, error: !!error, writableLength: stream.writableLength, atMs: performance.now() });
      callback?.(error);
    });
    record({ event: 'return', owner, id, returned, writableLength: stream.writableLength, atMs: performance.now(), callElapsedMs: performance.now() - started });
    return returned;
  };
}
observe(process.stdout, 'process.stdout');
const createWriteStream = fs.createWriteStream;
fs.createWriteStream = function (path, options) {
  const stream = createWriteStream(path, options);
  if (options?.fd === 1) observe(stream, 'fd1-write-stream');
  return stream;
};
syncBuiltinESMExports();
