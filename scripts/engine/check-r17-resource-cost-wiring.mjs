import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { prepareNativeProjectDefinition, prepareNativeSessionDefinition } from '../../studio/compiler/native-project-loader.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const contract = 'docs/design/R17-RESOURCE-FINGERPRINT-COST-v1.json';
const fixturePath = 'artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture = readJson(fixturePath), base = resolve('artifacts/engine-functional/r17-resource-cost-wiring');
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
// A bounded test probe verifies producer wiring before the production observer
// exists; it does not replace measurement/budget tests of that observer.
const probe = () => ({ records: [], measure(references, phase, action) {
  assert(this.records.length < 256);
  const result = action(); this.records.push({ references, phase, bytes: result.bytes, hash: result.hash }); return result;
} });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'resource-cost-wiring', 'BASELINE', jobs.map(({ root, seed }) => ({ id: `${seed.preset}/cold-and-cached-resource-observer`, run() {
  const row = { preset: seed.preset, root }; rows.push(row);
  try {
    const cold = probe(), warm = probe();
    const definition = prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend, cold);
    const coldAfterFirst = structuredClone(cold.records);
    const reused = prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend, warm);
    const plain = prepareNativeSessionDefinition(root, 'scripts/runtime.json', undefined, backend);
    const owned = prepareNativeProjectDefinition(root, 'scripts/runtime.json', backend);
    Object.assign(row, { cold: cold.records, warm: warm.records, resources: definition.resources, cacheIdentityPreserved: reused === definition && plain === definition, authorityEqual: JSON.stringify(owned.command) === JSON.stringify(definition.command) });
    assert.deepEqual(cold.records, coldAfterFirst, 'A cache must not retain its first caller observer.');
    assert.equal(reused, definition); assert.equal(plain, definition); assert.deepEqual(owned.command, definition.command);
    const paths = [...new Set(definition.resources.map(r => r.projectPath))]; assert(paths.length > 0);
    for (const phase of ['catalog-fingerprint', 'cold-revalidation']) assert.equal(cold.records.filter(r => r.phase === phase).length, paths.length);
    assert.equal(warm.records.length, paths.length * 2); assert(warm.records.every(r => r.phase === 'cache-revalidation'));
    for (const record of [...cold.records, ...warm.records]) {
      const resourcePath = record.references[0].projectPath;
      assert(record.references.every(r => r.projectPath === resourcePath));
      assert.equal(record.hash, hashFile(join(root, resourcePath))); assert(record.bytes > 0);
    }
    for (const [path, hash] of Object.entries(seed.sourceHashes)) assert.equal(hashFile(join(root, path)), hash);
    row.status = 'PASS'; return { resourcePaths: paths.length, coldReads: cold.records.length, warmReads: warm.records.length, callerIsolation: true, cacheIdentityPreserved: true, sourceUnchanged: true };
  } catch (error) { row.status = 'FAIL'; row.error = String(error.stack ?? error); throw error; }
  finally { writeFileSync(observations, JSON.stringify(rows, null, 2) + '\n'); }
} })), [...inputs], () => [observations]);
