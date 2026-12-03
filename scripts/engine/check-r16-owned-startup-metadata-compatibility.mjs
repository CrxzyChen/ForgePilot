import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const configPath = process.argv[2];
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const digest = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const config = read(configPath);
const inputs = { ...config.inputs, [configPath]: digest(configPath) };
for (const [p, h] of Object.entries(inputs)) assert.equal(digest(p), h, p);
const manifest = read(config.manifest);
const rawRecords = [];
for (const receiptPath of [manifest.firstPair, manifest.continuation]) {
  const receipt = read(receiptPath);
  for (const [p, h] of Object.entries(receipt.artifactHashes)) {
    if (!/raw-\d-(true|false)\.json$/u.test(p)) continue;
    assert.equal(digest(p), h, p);
    inputs[p] = h;
    rawRecords.push(read(p));
  }
}
assert.equal(rawRecords.length, 6);
let valid = 0;
const rejections = [];
const bundles = [];
for (const projection of manifest.sourceProjections) {
  assert.equal(digest(projection.snapshot), projection.originalSha256);
  assert.equal(digest(projection.source), projection.currentSha256);
  const oldText = readFileSync(projection.snapshot, 'utf8');
  assert.equal(oldText.split(projection.before).length - 1, 1);
  assert.equal(oldText.replace(projection.before, projection.after), readFileSync(projection.source, 'utf8'));
  inputs[projection.snapshot] = projection.originalSha256;
  inputs[projection.source] = projection.currentSha256;
  for (const [version, p] of [['old', projection.snapshot], ['current', projection.source]]) {
    const bundled = await build({ entryPoints: [p], bundle: true, write: false,
      platform: 'node', format: 'esm', packages: 'external', target: 'es2022',
      plugins: [{ name: 'snapshot-original-evidence-import', setup(b) {
        b.onResolve({ filter: /^\.\/evidence\.ts$/u }, () => ({ path: resolve('scripts/engine/evidence.ts') }));
      } }], logLevel: 'silent' });
    const text = bundled.outputFiles[0].text;
    bundles.push({ source: p, version, sha256: createHash('sha256').update(text).digest('hex') });
    const { validateOwnedStartup } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
    for (const [i, raw] of rawRecords.entries()) {
      const metadata = raw.ownedStartup;
      const check = value => validateOwnedStartup(value, metadata.brokerPid, metadata.requestSha256, metadata.observed);
      check(metadata); valid++;
      for (const [name, mutate] of [
        ['broker-as-native', v => { v.playerPid = v.brokerPid; }],
        ['wrong-birth-clock', v => { v.startUtcTicks = '1'; }],
        ['wrong-request', v => { v.requestSha256 = 'wrong'; }],
        ['wrong-counter-flag', v => { v.observed = !v.observed; }],
        ['wrong-dpi', v => { v.selectedMonitor.dpi = [96, 96]; }],
        ['negative-position', v => { v.startupPosition[0] = -1; }],
      ]) {
        const changed = structuredClone(metadata); mutate(changed);
        assert.throws(() => check(changed));
        rejections.push({ source: projection.source, version, record: i, id: name, status: 'PASS' });
      }
    }
  }
}
assert.equal(String(BigInt('504911232000000000')), '504911232000000000');
assert.equal(valid, 24); assert.equal(rejections.length, 144);
for (const [p, h] of Object.entries(inputs)) assert.equal(digest(p), h, p);
assert(!existsSync(config.output));
writeFileSync(config.output, JSON.stringify({ identity: config.identity,
  status: 'PASS_METADATA_COMPATIBILITY_ONLY', validNativeMetadataChecks: valid,
  rejections, bundles, hashes: inputs, sourceProjections: manifest.sourceProjections,
  nodeVersion: process.version, nativeWorkRerun: false, formalAdmission: false,
  scope: manifest.scope }, null, 2) + '\n');
console.log(JSON.stringify({ status: 'PASS_METADATA_COMPATIBILITY_ONLY', output: config.output, valid, controls: rejections.length }));
