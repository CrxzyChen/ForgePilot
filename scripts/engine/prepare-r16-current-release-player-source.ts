import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile } from './evidence.ts';

const priorRecord = resolve('artifacts/engine-functional/r16-player-audio-cursor-numeric100/prepared-n62_se_b/record-clvuc22d/record.json');
const prior = JSON.parse(readFileSync(priorRecord, 'utf8')) as {
  status: string; protectedHashes: Record<string, string>;
};
assert.equal(prior.status, 'RECORDED_AND_POST_WRITE_VERIFIED');
for (const [p, h] of Object.entries(prior.protectedHashes)) assert.equal(hashFile(p), h, p);
const parent = resolve('artifacts/engine-functional/r16-current-release-player-source');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'prepared-'));
const target = join(out, 'cargo-target');
mkdirSync(target);
const versions = {
  cargo: execFileSync('cargo', ['--version'], { encoding: 'utf8', windowsHide: true }).trim(),
  rustc: execFileSync('rustc', ['-Vv'], { encoding: 'utf8', windowsHide: true }).trim(),
  node: process.version,
};
const args = ['build', '--locked', '--offline', '--release', '-p', 'ai-game-player',
  '--bin', 'ai-game-player', '--target-dir', target, '--message-format=json-render-diagnostics'];
const inventory = nativeRuntimeEvidenceSources();
const sourceHashes = Object.fromEntries([...new Set([
  ...inventory, process.argv[1]!, 'scripts/engine/build-r16-current-release-player-source.py', priorRecord,
])].map(p => [resolve(p), hashFile(p)]));
const compileEnvironmentHashes = Object.fromEntries(['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'CC', 'CXX', 'CFLAGS', 'CXXFLAGS'].map(k => [k,
  process.env[k] === undefined ? null : createHash('sha256').update(process.env[k]!).digest('hex')]));
const contract = {
  identity: 'r16-current-private-release-player-source-build/1', status: 'FROZEN_BEFORE_BUILD',
  root: resolve('.'), out, target, command: ['cargo', ...args], versions, compileEnvironmentHashes,
  sourceHashes, protectedHashes: prior.protectedHashes, priorRecord,
  expectedExecutable: join(target, 'release', 'ai-game-player.exe'),
  expectedProfile: { optLevel: '3', test: false, debugAssertions: false, overflowChecks: false },
  admission: 'Cargo build-finished success plus one fresh non-test Release Player executable at the declared private target. All frozen sources and protected public/debug binaries/criteria must match before and after. This is a source-current build only; tests, runtime SDK support and performance are not inferred from compilation.',
  scope: 'Fresh empty private Cargo target with locked offline dependencies and unchanged repository Release profile. No canonical target/release output replacement or installation/publication. Build time excluded from runtime cold-ready/performance.',
  productSourceChanged: false, qualification: 'NOT_RUN', formalAdmission: false,
};
writeFileSync(join(out, 'contract.json'), JSON.stringify(contract, null, 2) + '\n');
console.log(JSON.stringify({ root: out, status: contract.status, sourceBindings: inventory.length,
  protectedPaths: Object.keys(prior.protectedHashes).length, newRuntimeActors: 0 }));
