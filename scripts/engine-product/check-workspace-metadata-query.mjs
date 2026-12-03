/** Authoring refresh against the actual current mixed runtime. */
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/runtime-host/native-session-host.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const contract = 'docs/development/contracts/N08-WORKSPACE-METADATA-QUERY.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const before = JSON.parse(readFileSync(spec.before, 'utf8'));
for (const row of before.sources) assert.equal(hashFile(row.snapshot), row.sha256);
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-yWGM93/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
assert.equal(hashFile(prepared.runtime.path), prepared.runtime.sha256);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/workspace-metadata-'));
const root = join(out, 'mixed');
const dependencies = await build({ entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const inputs = [...Object.keys(dependencies.metafile.inputs), contract, spec.before, ...before.sources.map(r => r.snapshot), preparedPath, prepared.runtime.path];
for (const [path, hash] of Object.entries(prepared.projectHashes)) {
  assert.equal(hashFile(path), hash);
  const sub = relative(prepared.project, path);
  assert(!sub.startsWith('..') && !sub.includes(':'));
  const dest = join(root, sub); mkdirSync(dirname(dest), { recursive: true }); copyFileSync(path, dest); inputs.push(path);
}
const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: prepared.runtime.path, playerExecutablePath: join(prepared.app, 'target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
async function counted(run) {
  const clone = globalThis.structuredClone; let largeClones = 0;
  globalThis.structuredClone = (value, ...args) => {
    if ((value?.backend === 'game-runtime' && value.renderSnapshot) || (value?.runtime?.backend === 'game-runtime' && value.runtime.renderSnapshot)) largeClones++;
    return clone(value, ...args);
  };
  try { return { value: await run(), largeClones }; } finally { globalThis.structuredClone = clone; }
}
try {
  const started = await registry.executeAsync('runtime.start', { ticks: 1, continuous: false, seed: 1801, recordInputs: false });
  assert.equal(started.data.tick, 1); assert(started.data.renderSnapshot.payload.drawables.length > 1100);
  await runEngineGate('N08', 'engine-product-development/1', 'workspace-metadata-query', 'CURRENT_NATIVE_METADATA_ISOLATION_NOT_WINDOW_QUALIFICATION', [
    { id: 'metadata-matches-full-query-with-zero-runtime-traversals', async run() {
      const full = await counted(() => registry.querySnapshot());
      const metadata = await counted(() => registry.queryMetadata());
      const { runtime, ...expected } = full.value;
      assert.equal(full.largeClones, 1); assert.equal(metadata.largeClones, 0);
      assert(!Object.hasOwn(metadata.value, 'runtime')); assert.deepEqual(metadata.value, expected);
      return { fullLargeClones: full.largeClones, metadataLargeClones: metadata.largeClones, tick: runtime.tick, drawables: runtime.renderSnapshot.payload.drawables.length };
    } },
    { id: 'concurrent-metadata-isolation-and-completed-query-freshness', async run() {
      const rows = await counted(() => Promise.all(Array.from({ length: 3 }, () => registry.queryMetadata())));
      assert.equal(rows.largeClones, 0);
      const expected = structuredClone(rows.value[1]);
      rows.value[0].files[0].path = 'mutated'; rows.value[0].commands.length = 0;
      rows.value[0].assets.length = 0; rows.value[0].history.undo = [];
      assert.deepEqual(rows.value[1], expected); assert.deepEqual(rows.value[2], expected);
      const path = 'scripts/metadata-fresh.txt'; writeFileSync(join(root, path), 'fresh');
      const fresh = await registry.queryMetadata(); assert(fresh.files.some(f => f.path === path));
      assert.deepEqual(fresh.commands, expected.commands); assert.deepEqual(fresh.assets, expected.assets);
      return { readers: 3, largeClones: rows.largeClones, freshFile: path, isolated: true };
    } },
    { id: 'full-query-and-metadata-query-coexist-with-independent-results', async run() {
      const values = await counted(() => Promise.all([registry.querySnapshot(), registry.queryMetadata(), registry.querySnapshot()]));
      assert.equal(values.largeClones, 3);
      const [a, metadata, b] = values.value; assert(!Object.hasOwn(metadata, 'runtime'));
      a.runtime.renderSnapshot.payload.drawables.length = 0; a.commands.length = 0; metadata.commands.length = 0;
      assert(b.runtime.renderSnapshot.payload.drawables.length > 1100); assert(b.commands.length > 0);
      assert((await registry.queryMetadata()).commands.length > 0);
      const native = await registry.executeAsync('runtime.read_state', {}); assert.equal(native.data.tick, 1); assert(native.data.renderSnapshot.payload.drawables.length > 1100);
      return { fullReaders: 2, metadataReaders: 1, largeClones: values.largeClones, runtimeUnchanged: true };
    } },
    { id: 'closed-owner-rejects-pending-and-new-metadata-queries', async run() {
      await registry.executeAsync('runtime.stop', {});
      const pending = registry.queryMetadata(); registry.dispose();
      await assert.rejects(pending, error => error.code === 'WORKSPACE_CLOSED');
      await assert.rejects(registry.queryMetadata(), error => error.code === 'WORKSPACE_CLOSED');
      return { pendingRejected: true, newRejected: true };
    } },
  ], inputs);
} finally {
  try { await registry.executeAsync('runtime.stop', {}); } catch { /* Already disposed. */ }
  registry.dispose(); await NativeSessionHost.shutdownIdleWorkers();
}
