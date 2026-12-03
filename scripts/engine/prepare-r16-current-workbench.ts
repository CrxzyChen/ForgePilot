import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

// Reuse a verified ordinary Studio build with explicitly bound Release engines.
// This is local development composition, not packaging or installation.
const paths = process.argv.slice(2);
assert.equal(paths.length, 3, 'Pass Studio build, Release Runtime and Release Player receipts');
const receipts = paths.map(path => {
  const receipt = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(receipt.status, 'PASS');
  assert.deepEqual(receipt.changedInputs, []);
  assert.deepEqual(receipt.skips, []);
  assert(receipt.cases.every((row: { status: string }) => row.status === 'PASS'));
  for (const [source, hash] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes }))
    assert.equal(hashFile(source), hash, source);
  return receipt;
});
const originalApp = join(dirname(receipts[0].cases[0].details.receipt), 'app');
const originalBuild = join(originalApp, 'dist/electron');
const runtime = 'target/release/game-runtime.exe', player = 'target/release/ai-game-player.exe';
assert.equal(receipts[1].cases[0].details.binary, runtime);
assert.equal(receipts[2].cases[0].details.binary, player);
const native = [runtime, player, 'target/debug/ui-runtime-v2.exe', 'target/debug/kernelctl.exe', 'target/debug/studio-host-clock.exe'];
const base = 'artifacts/engine-functional/r16-current-workbench-journeys';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'composition-')), appRoot = join(out, 'app');
const all = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name));
await runEngineGate('R16', 'r16-game-ui-audio/1', 'current-workbench-composition',
  'HASH_VERIFIED_CURRENT_DEVELOPMENT_COMPOSITION_NOT_JOURNEY_OR_PERFORMANCE', [{
    id: 'verified-current-Studio-build-Release-engines-and-explicit-debug-tools',
    run() {
      mkdirSync(join(appRoot, 'target/debug'), { recursive: true });
      for (const path of native) {
        const destination = join(appRoot, 'target/debug', path.split('/').at(-1)!);
        cpSync(path, destination);
        assert.equal(hashFile(destination), hashFile(path));
      }
      mkdirSync(join(appRoot, 'dist'));
      symlinkSync(resolve(originalBuild), join(appRoot, 'dist/electron'), 'junction');
      // Only binaries and the verified development bundle are reused by journeys.
      return { appRoot, originalBuild, studioBuildReceipt: paths[0],
        releaseRuntimeReceipt: paths[1], releasePlayerReceipt: paths[2], native,
        qualification: 'NOT_RUN' };
    },
  }], [...new Set([process.argv[1]!, 'scripts/engine/evidence.ts', ...paths, ...native,
    ...receipts.flatMap(receipt => [...Object.keys(receipt.hashes), ...Object.keys(receipt.artifactHashes)])])],
  () => [...all(join(appRoot, 'target')), ...all(originalBuild)]);
