/** Source-map-bound sample attribution; inclusive weights are never summed. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { hashFile } from '../engine/evidence.ts';
const require = createRequire(import.meta.url), { SourceMapConsumer } = require('source-map-js');
const receipt = resolve('artifacts/engine-functional/N08/studio-engine-profile-cpu/run-NPG12R/result.json');
const read = p => JSON.parse(readFileSync(p, 'utf8')), gate = read(receipt);
assert.equal(gate.status, 'PASS'); assert.deepEqual(gate.failures, []); assert.deepEqual(gate.skips, []); assert.deepEqual(gate.changedInputs, []);
const bindings = { [receipt]: hashFile(receipt), [import.meta.filename]: hashFile(import.meta.filename), [require.resolve('source-map-js')]: hashFile(require.resolve('source-map-js')) };
const replacement = resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-qx91KC/prepare-before-scalar-observer.mjs');
for (const [p, h] of Object.entries({ ...gate.hashes, ...gate.artifactHashes })) {
  const actual = resolve(p) === resolve('scripts/engine-product/prepare-studio-engine-profile.mjs') ? replacement : p;
  assert.equal(hashFile(actual), h, p); bindings[actual] = h;
}
const profilePath = gate.cases[0].details.cpu.path, profile = read(profilePath), maps = new Map(), rows = new Map(), parents = new Map();
assert.equal(hashFile(profilePath), gate.cases[0].details.cpu.sha256);
for (const node of profile.nodes) {
  assert(!rows.has(node.id)); const frame = node.callFrame;
  let mapped = null, bundle = null;
  if (frame.url?.startsWith('file:')) bundle = fileURLToPath(frame.url);
  else if (frame.url && isAbsolute(frame.url)) bundle = frame.url;
  if (bundle && frame.lineNumber >= 0 && frame.columnNumber >= 0 && existsSync(bundle + '.map')) {
    const path = resolve(bundle + '.map'), h = gate.hashes[path] ?? gate.artifactHashes[path]; assert(h, path); assert.equal(hashFile(path), h);
    let map = maps.get(path); if (!map) { map = new SourceMapConsumer(read(path)); maps.set(path, map); }
    mapped = map.originalPositionFor({ line: frame.lineNumber + 1, column: frame.columnNumber });
  }
  rows.set(node.id, { id: node.id, frame, mapped, selfUs: 0, samples: 0 });
  for (const child of node.children ?? []) { assert(!parents.has(child)); parents.set(child, node.id); }
}
assert.equal(profile.samples.length, profile.timeDeltas.length); let totalUs = 0;
const owners = new Map();
for (let i = 0; i < profile.samples.length; i++) {
  const row = rows.get(profile.samples[i]), delta = profile.timeDeltas[i]; assert(row && Number.isFinite(delta) && delta >= 0);
  row.selfUs += delta; row.samples++; totalUs += delta;
  const chain = []; for (let r = row; r; r = rows.get(parents.get(r.id))) chain.push(r);
  const owner = ['(idle)', '(program)', '(garbage collector)'].includes(row.frame.functionName) ? row.frame.functionName :
    chain.find(r => r.mapped?.source?.replaceAll('\\', '/').includes('/studio/'))?.mapped.source ?? row.frame.url ?? '(generated/native)';
  owners.set(owner || '(generated/native)', (owners.get(owner || '(generated/native)') ?? 0) + delta);
}
const ranked = [...rows.values()].sort((a, b) => b.selfUs - a.selfUs);
const result = { identity: 'n08-engine-profile-cpu-analysis/1', status: 'ATTRIBUTED_NOT_QUALIFIED', receipt, profilePath, bindings,
  samples: profile.samples.length, recordedDurationMs: (profile.endTime - profile.startTime) / 1000, sampledMs: totalUs / 1000,
  owners: [...owners].map(([source, us]) => ({ source, sampledMs: us / 1000, percent: 100 * us / totalUs })).sort((a, b) => b.sampledMs - a.sampledMs), nodes: ranked,
  limitation: 'Sample weights include program, idle, GC and generated/native frames. They are not exact function CPU times, frame durations or proof of a unique cause. Corrected observer comparison is separate.' };
const path = resolve(dirname(profilePath), 'cpu-analysis.json'); writeFileSync(path, JSON.stringify(result, null, 2), { flag: 'wx' });
console.log(JSON.stringify({ path, owners: result.owners.slice(0, 8), hot: ranked.slice(0, 8).map(r => ({ function: r.frame.functionName, mapped: r.mapped, sampledMs: r.selfUs / 1000 })) }));
