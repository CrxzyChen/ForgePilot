import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

// A successful build is independent of the attached audio journey's failure.
// This receipt authorizes reuse of those exact bytes, never upgrades that journey.
const input = process.argv[2]!;
const r = JSON.parse(readFileSync(input, 'utf8'));
assert.equal(r.task, 'ordinary-studio-audio2-window');
assert.deepEqual(r.changedInputs, []);
const hashes = { ...r.hashes, ...r.artifactHashes } as Record<string, string>;
for (const [p, h] of Object.entries(hashes)) assert.equal(hashFile(p), h, p);
const configPath = Object.keys(r.artifactHashes).find(p => p.endsWith('config.json'))!;
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const buildPath = join(dirname(configPath), 'build.json');
const build = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(build.exit, 0);
const receipt = join(config.out, 'workbench-result.json');
assert.equal(hashFile(receipt), hashes[receipt]);
const out = mkdtempSync('artifacts/engine-product/N06/workbench-build-');
writeFileSync(join(out, 'result.json'), JSON.stringify({
  identity: 'engine-audio-workbench-build/1', status: 'PASS', scope: 'CURRENT_SOURCE_BUILD_ONLY_NOT_AUDIO_JOURNEY',
  sourceReceipt: input, sourceJourneyStatus: r.status, failures: [], skips: [], changedInputs: [],
  cases: [{ id: 'compiled-current-complete-workbench', status: 'PASS', details: { receipt, appRoot: config.appRoot } }],
  hashes: { ...hashes, [input]: hashFile(input), [import.meta.filename]: hashFile(import.meta.filename) },
  artifactHashes: {},
}, null, 2) + '\n');
console.log(out);
