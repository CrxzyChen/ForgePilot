import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile, readJson } from '../engine/evidence.ts';
import { rustInputs } from '../r10/architecture-rust-regression.ts';

type RustCase = { name: string; target: string; status: string };
type RustReceipt = {
  status: string;
  hashes: Record<string, string>;
  binaries: Record<string, string>;
  changedInputs: unknown[];
  ignored: RustCase[];
  runs: Array<{
    exit: number;
    error?: string;
    log: string;
    cases: RustCase[];
    summaries: Array<{ passed: number; failed: number; ignored: number; filtered: number }>;
  }>;
};
const rustPath = process.argv[2];
assert(rustPath, 'Pass the complete current Rust regression result.json');
const beforePath = 'artifacts/r10-architecture/rust-regression/run-XWa4su/result.json';
const failureRoot = 'artifacts/engine-product/N02/audio-delivery-before-NYPV41';
const failure = readJson<{ status: string; failed: number; passed: number; log: string; logSha256: string }>(join(failureRoot, 'result.json'));
const snapshots = readJson<{ sources: Record<string, { copy: string; sha256: string }> }>(join(failureRoot, 'sources.json'));
const contentFailureRoot = 'artifacts/engine-product/N02/audio-content-before';
const contentFailure = readJson<{ status: string; failed: number; passed: number; log: string; logSha256: string }>(join(contentFailureRoot, 'result.json'));
const contentSnapshots = readJson<{ sources: Record<string, { copy: string; sha256: string }> }>(join(contentFailureRoot, 'sources.json'));
const automaticRoot = 'artifacts/engine-product/N02/audio-automatic-before';
const automaticFailure = readJson<typeof contentFailure>(join(automaticRoot, 'result.json'));
const automaticSnapshots = readJson<typeof contentSnapshots>(join(automaticRoot, 'sources.json'));
const rust = readJson<RustReceipt>(rustPath), before = readJson<RustReceipt>(beforePath);
const inputs = [...new Set([
  import.meta.filename, ...rustInputs(), rustPath, beforePath,
  'docs/development/contracts/N02-RELIABLE-OUTPUTS.md',
  'schemas/native-audio-delivery-receipt.json',
  join(automaticRoot, 'result.json'), join(automaticRoot, 'sources.json'), automaticFailure.log,
  ...Object.values(automaticSnapshots.sources).map(s => s.copy),
  join(failureRoot, 'result.json'), join(failureRoot, 'sources.json'), failure.log,
  ...Object.values(snapshots.sources).map(s => s.copy),
  join(contentFailureRoot, 'result.json'), join(contentFailureRoot, 'sources.json'), contentFailure.log,
  ...Object.values(contentSnapshots.sources).map(s => s.copy),
  ...rust.runs.map(r => r.log), ...Object.keys(rust.binaries),
])];
const hashes = Object.fromEntries(inputs.map(p => [p, hashFile(p)]));
const cases: Array<{ id: string; status: string; details?: unknown; error?: string }> = [];
function check(id: string, run: () => unknown) {
  try { cases.push({ id, status: 'PASS', details: run() }); }
  catch (error) { cases.push({ id, status: 'FAIL', error: String(error) }); }
}
check('executed-short-sound-failure-preserved', () => {
  assert.equal(failure.status, 'EXPECTED_FAILURE');
  assert.equal(failure.passed, 0); assert.equal(failure.failed, 1);
  assert.equal(hashFile(failure.log), failure.logSha256);
  assert.match(readFileSync(failure.log, 'utf8'), /0 passed; 1 failed; 0 ignored/u);
  for (const snapshot of Object.values(snapshots.sources)) assert.equal(hashFile(snapshot.copy), snapshot.sha256);
  return { failureRoot, failed: 1 };
});
const current = rust.runs.flatMap(r => r.cases);
check('executed-late-automatic-retry-failure-preserved', () => {
  assert.equal(automaticFailure.status, 'EXPECTED_FAILURE');
  assert.equal(automaticFailure.passed, 0); assert.equal(automaticFailure.failed, 1);
  assert.equal(hashFile(automaticFailure.log), automaticFailure.logSha256);
  assert.match(readFileSync(automaticFailure.log, 'utf8'), /0 passed; 1 failed; 0 ignored/u);
  for (const snapshot of Object.values(automaticSnapshots.sources)) assert.equal(hashFile(snapshot.copy), snapshot.sha256);
  return { automaticRoot, failed: 1 };
});
check('executed-content-identity-failure-preserved', () => {
  assert.equal(contentFailure.status, 'EXPECTED_FAILURE');
  assert.equal(contentFailure.passed, 0); assert.equal(contentFailure.failed, 1);
  assert.equal(hashFile(contentFailure.log), contentFailure.logSha256);
  assert.match(readFileSync(contentFailure.log, 'utf8'), /0 passed; 1 failed; 0 ignored/u);
  for (const snapshot of Object.values(contentSnapshots.sources)) assert.equal(hashFile(snapshot.copy), snapshot.sha256);
  return { contentFailureRoot, failed: 1 };
});
check('complete-rust-coverage-current-and-original-outcomes-preserved', () => {
  assert.equal(rust.status, 'PASS'); assert.equal(before.status, 'PASS');
  assert.deepEqual(rust.changedInputs, []);
  for (const [path, hash] of Object.entries({ ...rust.hashes, ...rust.binaries })) assert.equal(hashFile(path), hash, path);
  for (const path of rustInputs()) assert.equal(rust.hashes[path], hashFile(path), path);
  for (const run of rust.runs) {
    assert.equal(run.exit, 0); assert(!run.error);
    assert(run.summaries.every(s => s.failed === 0 && s.filtered === 0));
  }
  const id = (c: RustCase) => c.target + '::' + c.name;
  const currentById = new Map(current.map(c => [id(c), c.status]));
  const originals = before.runs.flatMap(r => r.cases);
  for (const c of originals) assert.equal(currentById.get(id(c)), c.status, id(c));
  assert.deepEqual(rust.ignored, before.ignored);
  return { originalCases: originals.length, cases: current.length, passed: current.filter(c => c.status === 'ok').length, ignoredUnaccepted: rust.ignored.length };
});
for (const [module, name] of [
  ['native_audio_port_v2', 'player_audio_short_start_stopped_during_owner_stall_has_terminal_receipt'],
  ['native_audio_port_v2', 'player_audio_delivery_late_automatic_selection_cannot_retry_rejected_intent'],
  ['native_audio_port_v2', 'player_audio_delivery_capacity_refusal_preserves_clock_and_releases_only_read_receipts'],
  ['native_audio_port_v2', 'player_audio_delivery_pending_deadline_and_explicit_recovery_get_distinct_receipts'],
  ['native_audio_port_v2', 'player_audio_delivery_native_start_timeout_keeps_owner_until_return_and_silences_cursor'],
  ['native_audio_port_v2', 'player_audio_delivery_device_commit_failure_is_not_a_start_acknowledgement'],
  ['native_audio_port_v2', 'player_audio_delivery_session_replacement_and_elapsed_short_sound_have_explicit_outcomes'],
  ['native_audio_port_v2', 'player_audio_delivery_decode_failure_terminates_the_accepted_intent'],
  ['native_audio_port_v2', 'player_audio_delivery_changed_content_under_same_voice_identity_is_new_attempt'],
  ['native_audio_app_v2', 'player_audio_host_flush_receives_each_attempt_and_bounds_only_consumed_history'],
  ['native_audio_voice_batch', 'player_audio_batch_delivery_cancellation_rejects_prefetched_samples_independently_of_device'],
]) {
  check(name!, () => {
    const matching = current.filter(c => c.target === 'player' && c.name === `${module}::tests::${name}`);
    assert.equal(matching.length, 1); assert.equal(matching[0]!.status, 'ok');
    return { test: matching[0]!.name, log: rust.runs[1]!.log };
  });
}
const changedInputs = Object.entries(hashes).filter(([p, hash]) => hashFile(p) !== hash);
const status = cases.every(c => c.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL';
mkdirSync('artifacts/engine-product/N02', { recursive: true });
const out = mkdtempSync('artifacts/engine-product/N02/player-audio-delivery-');
writeFileSync(join(out, 'result.json'), JSON.stringify({
  identity: 'engine-player-audio-delivery/1', plan: 'engine-product-development/1', task: 'N02-03',
  status, scope: 'PLAYER_OWNER_AND_HOST_RECEIPTS_WITH_CONTROLLED_DEVICE',
  cases, changedInputs, hashes, rustPath, failureRoot, contentFailureRoot,
  physicalPlayback: 'NOT_MEASURED', studioDownstream: 'NOT_ACCEPTED',
  ordinaryPublicWindowAcceptance: 'NOT_RUN_BY_THIS_RECEIPT',
  acknowledgements: { accepted: 'bounded attempt reserved before state commit', started: 'device batch commit accepted', receipt: 'host consumed terminal attempt', physicalSound: 'separate measurement required' },
}, null, 2) + '\n');
console.log(JSON.stringify({ out, status, cases: cases.length }));
assert.equal(status, 'PASS');
