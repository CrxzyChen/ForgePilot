import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const destination = process.env.R17_MEDIA_CHUNK_LOG;
if (!destination) throw Error('Missing private media chunk observer destination');
const stringify = JSON.stringify, createWriteStream = fs.createWriteStream;
const record = row => fs.appendFileSync(destination, stringify(row) + '\n');
JSON.stringify = function (...args) {
  const before = process.memoryUsage(), value = Reflect.apply(stringify, JSON, args);
  if (typeof value === 'string' && value.length > 3153920)
    record({ event: 'large-json', codeUnits: value.length, bytes: Buffer.byteLength(value), before, after: process.memoryUsage() });
  return value;
};
fs.createWriteStream = function (...args) {
  const stream = Reflect.apply(createWriteStream, fs, args);
  if (args[1]?.fd === 1) {
    const write = stream.write.bind(stream); let sequence = 0;
    stream.write = function (chunk, encoding, callback) {
      if (typeof encoding === 'function') { callback = encoding; encoding = undefined; }
      const id = ++sequence, bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk, encoding) : chunk.byteLength;
      record({ event: 'submit', id, bytes, memory: process.memoryUsage() });
      return write(chunk, encoding, error => { record({ event: 'callback', id, error: !!error, memory: process.memoryUsage() }); callback?.(error); });
    };
  }
  return stream;
};
syncBuiltinESMExports();
