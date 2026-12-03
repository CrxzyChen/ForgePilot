import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import { NativeResourceCostObserver } from '../../studio/compiler/native-resource-cost.ts';
import { prepareNativeResources } from '../../studio/compiler/native-resource-catalog.ts';
import { prepareNativeSessionDefinition } from '../../studio/compiler/native-project-loader.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contract = 'docs/design/R17-RESOURCE-FINGERPRINT-COST-v1.json';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson(fixturePath), base = resolve('artifacts/engine-functional/r17-resource-cost-observer');
mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const rows = [], observations = join(out, 'observations.json');
const backend = { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') };
const deps = await build({ entryPoints: [process.argv[1]], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const inputs = new Set([process.argv[1], contract, fixturePath, process.execPath, backend.imageInspectorExecutable, backend.uiFontPath, ...Object.keys(deps.metafile.inputs)]);
const jobs = fixture.presets.map(seed => {
  const root = join(out, seed.preset); mkdirSync(root);
  for (const [path, hash] of Object.entries(seed.sourceHashes)) {
    const source = join(seed.root, path), target = join(root, path); assert.equal(hashFile(source), hash);
    mkdirSync(dirname(target), { recursive: true }); copyFileSync(source, target); inputs.add(source); inputs.add(target);
  }
  return { root, seed };
});
const flush = () => writeFileSync(observations, JSON.stringify(rows, null, 2) + '\n');
const capture = action => { try { action(); } catch (error) { return error; } throw Error('Expected rejection'); };
const footprint = observer => { const result = observer.snapshot(); assert(Buffer.byteLength(JSON.stringify(result)) <= 524288); return result; };
const tests = jobs.map(({ root, seed }) => ({ id: `${seed.preset}/resource-fingerprint-cost-and-recovery`, run() {
  const row = { preset: seed.preset, root }; rows.push(row);
  const cost = new NativeResourceCostObserver(), warm = new NativeResourceCostObserver();
  try {
    const definition = prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend, cost);
    row.cold = footprint(cost);
    assert.equal(prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend, warm), definition);
    row.warm = footprint(warm);
    assert.equal(prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend), definition);
    assert.deepEqual(cost.snapshot(), row.cold); assert.deepEqual(warm.snapshot(), row.warm);
    const paths = [...new Set(definition.resources.map(r => r.projectPath))];
    for (const report of [row.cold, row.warm]) {
      assert.equal(report.complete, true); assert.equal(report.records.length, 2 * paths.length);
      for (const record of report.records) {
        assert.equal(record.hashedBytes, statSync(join(root, record.path)).size);
        assert.equal(record.contentHash, hashFile(join(root, record.path)));
        assert.equal(record.operationSucceeded, true); assert.equal(record.errorCode, null);
        assert(record.elapsedMs >= 0);
        assert.deepEqual(record.resources, definition.resources.filter(r => r.projectPath === record.path).map(r => ({ id: r.id, expectedHash: r.derivedHash ?? r.sourceHash })));
      }
    }
    assert(row.warm.records.every(r => r.phase === 'cache-revalidation'));
    const exposed = cost.snapshot(); exposed.records[0].resources[0].id = 'consumer:mutation';
    assert.deepEqual(cost.snapshot(), row.cold);
    const resource = definition.resources[0], file = join(root, resource.projectPath), original = readFileSync(file);
    const bad = Buffer.from(original); bad[0] ^= 1;
    const changedCost = new NativeResourceCostObserver();
    try {
      writeFileSync(file, bad);
      const failure = capture(() => prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend, changedCost));
      assert.equal(failure.code, 'NATIVE_RESOURCE_HASH_MISMATCH'); assert.equal(failure.details.resourceId, resource.id);
      row.changed = { code: failure.code, details: failure.details, report: footprint(changedCost) };
      assert(row.changed.report.records.some(r => r.path === resource.projectPath && r.contentHash === hashFile(file) && r.operationSucceeded));
    } finally { writeFileSync(file, original); }
    assert.deepEqual(prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend).command, definition.command);
    const hidden = file + '.missing-for-cost-check';
    assert(resolve(file).startsWith(out + sep) && resolve(hidden).startsWith(out + sep));
    const missingCost = new NativeResourceCostObserver();
    renameSync(file, hidden);
    try {
      const failure = capture(() => prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend, missingCost));
      assert.equal(failure.code, 'ENOENT');
      row.missing = { code: failure.code, report: footprint(missingCost) };
      const failed = row.missing.report.records.find(r => !r.operationSucceeded);
      assert(failed); assert.equal(failed.path, resource.projectPath); assert.equal(failed.errorCode, 'ENOENT');
      assert.equal(failed.hashedBytes, null); assert.equal(failed.contentHash, null);
    } finally { renameSync(hidden, file); }
    assert.deepEqual(prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend).command, definition.command);
    for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(root, path)), hash);
    row.status = 'PASS'; return { resourcePaths: paths.length, coldRecords: row.cold.records.length, warmRecords: row.warm.records.length, hashMismatchPreserved: true, missingFilePreserved: true, restoredSource: true, detachedSnapshot: true };
  } catch (error) { row.status = 'FAIL'; row.error = String(error.stack ?? error); throw error; }
  finally { flush(); }
} }));
tests.push({ id: 'shared-path-aliases-own-one-real-read', run() {
  const first = fixture.presets[0], root = first.root;
  const definition = prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend);
  const original = definition.resources[0], refs = [original, { ...original, id: 'resource:cost-alias' }];
  const catalog = JSON.stringify({ version: 'native-resource-catalog/3', resources: refs });
  const cost = new NativeResourceCostObserver(); let reads = 0;
  const result = prepareNativeResources('resources/catalog.json', 'game-project/10', () => catalog, path => {
    reads++; const file = join(root, path); return { hash: hashFile(file), bytes: statSync(file).size };
  }, cost);
  assert.deepEqual(result, refs); assert.equal(reads, 1);
  const report = footprint(cost); assert.equal(report.records.length, 1); assert.equal(report.records[0].resources.length, 2);
  rows.push({ id: 'aliases', reads, report, status: 'PASS' }); flush(); return { physicalFingerprints: 1, semanticOwners: 2 };
} });
tests.push({ id: 'bounded-collector-continues-work-and-preserves-errors', run() {
  const ref = { id: 'resource:a', kind: 'mesh', projectPath: 'a.obj', sourceHash: '0'.repeat(64) };
  const result = { bytes: 3, hash: '0'.repeat(64) }; let calls = 0;
  const count = new NativeResourceCostObserver();
  for (let i = 0; i < 300; i++) assert.equal(count.measure([ref], 'catalog-fingerprint', () => { calls++; return result; }), result);
  const countReport = footprint(count); assert.equal(calls, 300); assert.equal(countReport.records.length, 256); assert.equal(countReport.droppedRecords, 44); assert.equal(countReport.complete, false);
  const huge = new NativeResourceCostObserver(), references = Array.from({ length: 1024 }, (_, i) => ({ ...ref, id: `resource:${i}-` + 'x'.repeat(230) }));
  let hugeCalls = 0;
  for (let i = 0; i < 2; i++) huge.measure(i ? [ref] : references, 'catalog-fingerprint', () => { hugeCalls++; return result; });
  const hugeReport = footprint(huge); assert.equal(hugeCalls, 2); assert.equal(hugeReport.records.length, 0); assert.equal(hugeReport.droppedRecords, 2);
  const failed = new NativeResourceCostObserver(), originalError = new ProjectError('NATIVE_PROJECT_FILE_LIMIT', ref.projectPath);
  assert.equal(capture(() => failed.measure([ref], 'catalog-fingerprint', () => { throw originalError; })), originalError);
  const failureReport = footprint(failed); assert.equal(failureReport.records[0].hashedBytes, null); assert.equal(failureReport.records[0].errorCode, originalError.code);
  const nested = new NativeResourceCostObserver(); let nestedCalls = 0;
  function visit(depth) { return nested.measure([ref], 'cold-revalidation', () => { nestedCalls++; if (depth) visit(depth - 1); return result; }); }
  visit(279); const nestedReport = footprint(nested); assert.equal(nestedCalls, 280); assert.equal(nestedReport.records.length, 256); assert.equal(nestedReport.droppedRecords, 24);
  rows.push({ id: 'bounds', calls, countReport, hugeCalls, hugeReport, failureReport, originalErrorPreserved: true, nestedCalls, nestedReport, status: 'PASS' }); flush();
  return { continuedCalls: calls + hugeCalls + nestedCalls, recordLimit: 256, byteLimit: 524288, errorIdentityPreserved: true, nestedAdmissionBounded: true };
} });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'resource-cost-observer', 'BASELINE', tests, [...inputs], () => [observations]);
