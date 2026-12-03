import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';

const [priorPath, folder] = process.argv.slice(2) as [string, string];
const out = resolve(folder);
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const prior = read(priorPath);
assert.equal(prior.task, 'studio-audio-journey-capture');
assert.equal(prior.status, 'FAIL'); assert.deepEqual(prior.changedInputs, []);
const bound = { ...prior.hashes, ...prior.artifactHashes } as Record<string, string>;
for (const [p, h] of Object.entries(bound)) assert.equal(hashFile(p), h, p);
const oldConfig = read(Object.keys(prior.artifactHashes).find(p => p.endsWith('config.json'))!);
const config = read(join(out, 'config.json'));
assert.equal(config.out, out); assert.equal(resolve(config.root), join(out, 'project'));
for (const key of ['appRoot', 'observer', 'bridgeScript']) assert.equal(config[key], oldConfig[key]);
const all = (p: string) => readdirSync(p, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const sources = all(oldConfig.root).filter(p => !relative(oldConfig.root, p).split(/[\\/]/u).includes('.aigame'));
for (const p of sources) assert.equal(hashFile(join(config.root, relative(oldConfig.root, p))), hashFile(p), p);
assert.deepEqual(read(join(out, 'exit.json')), { code: 0, stdio: 'inherit' });
const capture = read(join(out, 'result.json'));
assert.equal(capture.status, 'CAPTURED_NOT_QUALIFIED'); assert(capture.lastTick >= 700);
assert.equal(capture.final.starts, 96); assert.equal(capture.final.stops, 96); assert.equal(capture.final.decodes, 4);
assert.equal(capture.final.overflow, false); assert.equal(capture.fullWorkbench, true);
assert.deepEqual(capture.errors, []);
const pcm = read(join(out, 'loopback/capture.json'));
assert.deepEqual(pcm.errors, []); assert.equal(pcm.overrun, false); assert(pcm.packets.length > 100);
const receipt = mkdtempSync('artifacts/engine-product/N06/direct-studio-capture-');
writeFileSync(join(receipt, 'result.json'), JSON.stringify({
  identity: 'engine-direct-studio-audio-capture/1', status: 'PASS',
  scope: 'UNMODIFIED_COMPLETE_WORKBENCH_PROBE_DIRECT_PARENT_STDIO_RAW_CAPTURE_ONLY',
  preservedFailure: priorPath, limitations: ['The maintained wrapper using piped parent output failed at startup overload. Direct inherited-stdio launch completed; cause and stability remain unresolved, not N08-qualified. Numerical analysis and listening are separate.'],
  failures: [], skips: [], changedInputs: [],
  cases: [{ id: 'actual-direct-Workbench-SDK-700ticks-96starts-96stops-endpoint', status: 'PASS', details: {
    destination: out, lastTick: capture.lastTick, starts: 96, stops: 96, packets: pcm.packets.length, samples: pcm.samples,
  } }],
  hashes: { ...bound, [priorPath]: hashFile(priorPath), [import.meta.filename]: hashFile(import.meta.filename),
    ...Object.fromEntries(sources.map(p => [join(config.root, relative(oldConfig.root, p)), hashFile(p)])) },
  artifactHashes: Object.fromEntries(all(out).filter(p => !relative(out, p).startsWith('project')).map(p => [p, hashFile(p)])),
}, null, 2) + '\n');
console.log(receipt);
