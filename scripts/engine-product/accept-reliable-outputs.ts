import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression();
const paths = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as Record<string, string>;
assert.deepEqual(Object.keys(paths).sort(), ['guard', 'ordinary', 'player', 'public', 'react', 'studio', 'studioHost', 'ui', 'windows']);
const receipts = Object.fromEntries(Object.entries(paths).map(([name, path]) => {
  const value = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(value.status, 'PASS', name);
  for (const field of ['changed', 'changedInputs', 'failures', 'skips']) if (value[field]) assert.deepEqual(value[field], [], name + ':' + field);
  for (const [p, hash] of Object.entries({ ...value.hashes, ...value.artifactHashes, ...value.fixtureHashes })) assert.equal(hashFile(p), hash, p);
  if (value.cases) assert(value.cases.every((c: {status: string}) => c.status === 'PASS'), name);
  return [name, value];
}));
assert.equal(receipts.player.cases.length, 15);
assert.equal(receipts.studio.cases.length, 11);
assert.equal(receipts.studioHost.cases.length, 9);
assert.equal(receipts.public.cases.length, 6);
assert.equal(receipts.windows.cases.length, 5);
assert.equal(receipts.ui.cases.length, 1);
assert.equal(receipts.guard.cases.length, 4);
assert.deepEqual(receipts.react.probe.cases, ['same-turn-reliable-audio-commits', 'react-render-no-duplicate', 'bus-change-latest-state', 'replacement-lease', 'unmount-releases-subscription']);
assert.deepEqual(receipts.ordinary.probe.records.map((r: {id: string}) => r.id), ['ordinary-worker-input-save-audio-with-visual-frame-held', 'short-intent-rejected-successor-device-started', 'ordered-actual-committed-input-and-save-receipts', 'ordinary-stop-owner-retired']);
const [held, delivered, committed, stopped] = receipts.ordinary.probe.records;
assert(held.state.tick > held.state.presentedTick); assert.equal(held.state.pendingFrames, 1);
assert.equal(delivered.state.starts, 1); assert.equal(delivered.state.state.delivery.acknowledged, 2);
assert.equal(committed.audit.applied, 2); assert.equal(committed.saved.consumedOnceBySdk, true);
assert.equal(stopped.state.state.phase, 'inactive');
const required = [
  'independent_host_commits_without_consumer_and_preserves_input_order',
  'full_consumer_queue_is_bounded_overloads_and_cancel_has_reserved_terminal',
  'slow_worker_keeps_controls_live_and_cancels_accepted_inputs',
  'independent_host_save_load_keeps_order_and_requires_restore_consumption',
  'sdk_fault_receipt_retry_and_failed_consumer_tick_are_atomic',
  'player_projection_refresh_preserves_audio2_revision_chain_on_ordinary_host',
];
for (const name of required) {
  const matches = rust.runs[1].cases.filter((c: {name: string}) => c.name.endsWith('::' + name));
  assert.equal(matches.length, 1, name); assert.equal(matches[0].status, 'ok', name);
}
const failurePaths = ['artifacts/engine-product/N02/studio-audio-delivery-BZJLv2/result.json', 'artifacts/engine-product/N02/studio-audio-delivery-ctOOaP/result.json'];
const failureArtifacts: string[] = [];
for (const [index, path] of failurePaths.entries()) {
  const before = JSON.parse(readFileSync(path, 'utf8')); assert.equal(before.status, 'FAIL');
  assert.equal(before.cases.filter((c: {status: string}) => c.status === 'FAIL').length, index === 0 ? 2 : 1);
  const snapshotPath = path.replace('result.json', 'failure-source-snapshots.json');
  const snapshots = index === 0 ? before.sourceSnapshots : JSON.parse(readFileSync(snapshotPath, 'utf8')).sourceSnapshots;
  for (const [original, copy] of Object.entries(snapshots)) { assert.equal(hashFile(copy as string), before.hashes[original], original); failureArtifacts.push(copy as string); }
  for (const [p, hash] of Object.entries(before.artifactHashes)) { assert.equal(hashFile(p), hash, p); failureArtifacts.push(p); }
  if (index === 1) failureArtifacts.push(snapshotPath);
}
const sources = [import.meta.filename, 'docs/development/contracts/N02-RELIABLE-OUTPUTS.md', 'schemas/native-audio-delivery-receipt.json', ...failurePaths, ...failureArtifacts, ...Object.values(paths), rust.report];
const out = mkdtempSync('artifacts/engine-product/N02/reliable-outputs-acceptance-');
writeFileSync(join(out, 'result.json'), JSON.stringify({
  identity: 'engine-reliable-outputs-acceptance/1', plan: 'engine-product-development/1', task: 'N02-03', status: 'PASS',
  acceptedCriteria: ['N02-03-A1', 'N02-03-A2', 'N02-03-A3'], receipts: paths,
  hashes: { ...rust.hashes, ...rust.binaries, ...Object.fromEntries(sources.map(p => [p, hashFile(p)])) },
  rustReport: rust.report, requiredRustCases: required, ignoredUnaccepted: rust.ignored.length,
  failures: [], skips: [], changedInputs: [],
  acknowledgementMeanings: { transport: 'releases transmission ownership', application: 'accepted authoritative commit', device: 'backend accepted start, not physical sound', presentation: 'graphics may merge newest complete state independently' },
  limitations: ['Physical sound/loopback and end-to-end latency are not measured by this acceptance.', 'Studio ordinary SDK/Worker/Workbench effects/WebAudio are real; the probe holds presentation RAF and resource reads, and does not mount the entire editor shell.', 'Player owner failure cases use a controlled device; five additional ordinary windows exercise actual native device controls.', 'Original 131 explicitly ignored Rust cases remain unaccepted. Performance qualification is separate.'],
}, null, 2) + '\n');
console.log(JSON.stringify({out,status:'PASS',acceptedCriteria:3}));
