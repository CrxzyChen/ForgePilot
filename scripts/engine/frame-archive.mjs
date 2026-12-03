import { createScratch, removeScratch } from '../../studio/workspace/workspace-storage.mjs';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const frameName = /^(sdk|frame)-[0-9]+\.json$/u;

export async function restoreFrames(archive, destination) {
  // A new directory also prevents following links or overwriting an earlier replay.
  mkdirSync(destination, {mode: 0o700});
  const stream = createGunzip();
  const lines = createInterface({input: stream, crlfDelay: Infinity});
  let count = 0;
  await Promise.all([
    pipeline(createReadStream(archive), stream),
    (async () => {
      try {
        for await (const line of lines) {
          const {name, json, sha256} = JSON.parse(line);
          if (typeof name !== 'string' || !frameName.test(name) || typeof json !== 'string' ||
              createHash('sha256').update(json).digest('hex') !== sha256) throw Error('Invalid archived frame');
          writeFileSync(join(destination, name), json, {flag: 'wx'});
          count++;
        }
      } finally { lines.close(); stream.destroy(); }
    })(),
  ]);
  return count;
}

/** One JSON Lines record per original UTF-8 frame, in playback order. */
export async function archiveFrames(paths, destination) {
  function* records() {
    for (const path of paths) {
      const bytes = readFileSync(path);
      yield JSON.stringify({ name: basename(path), sha256: createHash('sha256').update(bytes).digest('hex'),
        json: bytes.toString('utf8') }) + '\n';
    }
  }
  const pending = destination + '.pending';
  try {
    await pipeline(Readable.from(records()), createGzip({level: 1}), createWriteStream(pending, {flags: 'wx'}));
    renameSync(pending, destination);
  } catch (error) {
    if (error.code !== 'EEXIST') { try { unlinkSync(pending); } catch {} }
    throw error;
  }
}

// Renderers consume ordinary individual files during measurement. Compression
// starts only after the measured callback exits and preserves partial traces.
export async function withFrameCapture(output, evidence, measure) {
  const scratch = createScratch('frame-capture');
  const paths = [];
  function record(name, json) {
    if (!frameName.test(name)) throw Error('Unexpected frame name');
    const path = join(scratch,name);
    writeFileSync(path,json,{flag:'wx'});
    paths.push(path);
  }
  try {
    return await measure(paths,record,scratch);
  } finally {
    const archive = join(output,'sdk-frames.jsonl.gz');
    await archiveFrames(paths,archive);
    evidence.push(archive);
    removeScratch(scratch,'frame-capture');
  }
}
