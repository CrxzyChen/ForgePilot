import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resourceFixtures } from './r17-workbench-resource-fixtures.mjs';

const executable = resolve(process.argv[2]);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const parent = resolve('artifacts/engine-functional/r17-resource-media-formats');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'prepared-'));
const sources = resourceFixtures().filter(spec => spec.kind !== 'model');
for (const spec of sources) writeFileSync(join(out, spec.name), spec.bytes);
const calls = [];
function run(args) {
  const child = spawnSync(executable, args, { windowsHide: true, encoding: 'utf8' });
  calls.push({ args, exitCode: child.status, stdout: child.stdout, stderr: child.stderr });
  assert.equal(child.status, 0, child.stderr);
  return child.stdout;
}
const version = run(['-version']);
run(['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', join(out, 'review.png'), '-frames:v', '1', '-q:v', '1', '-pix_fmt', 'yuvj444p', join(out, 'review.jpg')]);
writeFileSync(join(out, 'review.jpeg'), readFileSync(join(out, 'review.jpg')));
for (const [extension, codec] of [['mp3', 'libmp3lame'], ['ogg', 'libvorbis']])
  run(['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', join(out, 'review.wav'), '-c:a', codec, '-q:a', '4', '-map_metadata', '-1', join(out, `review.${extension}`)]);
const files = ['jpg', 'jpeg', 'mp3', 'ogg'].map(extension => {
  const path = join(out, `review.${extension}`), bytes = readFileSync(path);
  return { name: `review.${extension}`, path, kind: ['jpg', 'jpeg'].includes(extension) ? 'image' : 'audio', sha256: sha(bytes), size: bytes.length };
});
const manifest = {
  identity: 'r17-workbench-media-formats/1',
  tool: { executable, sha256: sha(readFileSync(executable)), version, source: 'https://www.gyan.dev/ffmpeg/builds/', upstreamDownloadIndex: 'https://ffmpeg.org/download.html' },
  generator: { path: resolve(process.argv[1]), sha256: sha(readFileSync(process.argv[1])) },
  sourceGenerator: { path: resolve('scripts/engine/r17-workbench-resource-fixtures.mjs'), sha256: sha(readFileSync('scripts/engine/r17-workbench-resource-fixtures.mjs')) },
  sources: sources.map(spec => ({ path: join(out, spec.name), sha256: sha(spec.bytes) })),
  files, calls,
  assertions: { width: 128, height: 96, jpegInteriorRgbTolerance: 3, durationSeconds: [0.9, 1.15], middleSignalHz: [435, 445], middleRms: [0.19, 0.24] },
  qualification: 'NOT_RUN', physicalAudibility: 'NOT_RUN',
};
const path = join(out, 'manifest.json');
writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ manifest: path, files: files.map(file => ({ name: file.name, bytes: file.size })) }));
