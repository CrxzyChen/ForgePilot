import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson } from './evidence.ts';

type Build = { executable: string; executableSha256: string; cargoOutputExecutable: string; sourceHashes: Record<string, string>; versions: { rustc: string } };
const priorPath = resolve('artifacts/engine-functional/r16-player-source-readmission/prepared-4wSq2O/build-binding.json');
const prior = readJson<Build>(priorPath);
assert.equal(hashFile(prior.executable), prior.executableSha256);
const base = resolve('artifacts/engine-functional/r18-current-release'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'prepared-')), target = join(out, 'cargo-target');
const paths = [...nativeRuntimeEvidenceSources(), process.argv[1]!, 'scripts/engine/build-r18-current-release.py',
  'scripts/engine/r18-owned-process-snapshot.py', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  'docs/design/R18-COMBINED-CONTRACT-v1.json'];
const sourceHashes = Object.fromEntries([...new Set(paths.map(p => resolve(p)))].map(p => [p, hashFile(p)]));
const priorDrift = Object.entries(prior.sourceHashes).filter(([p, h]) => !existsSync(p) || hashFile(p) !== h)
  .map(([p, h]) => ({ path: p, before: h, current: existsSync(p) ? hashFile(p) : null }));
const addedSources = Object.keys(sourceHashes).filter(p => !(p in prior.sourceHashes));
const protectedPaths = [prior.executable, 'target/debug/ai-game-player.exe', 'target/debug/game-runtime.exe',
  'target/release/ai-game-player.exe', 'target/release/game-runtime.exe', 'lib/roadmap.ts',
  'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
  'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json'].filter(existsSync).map(p => resolve(p));
const versions = {
  cargo: execFileSync('cargo', ['--version'], { encoding: 'utf8', windowsHide: true }).trim(),
  rustc: execFileSync('rustc', ['-Vv'], { encoding: 'utf8', windowsHide: true }).trim(), node: process.version,
};
assert.equal(versions.rustc, prior.versions.rustc, 'Cache compiler version differs');
const contract = {
  identity: 'r18-current-private-release-build/1', status: 'FROZEN_BEFORE_BUILD', root: resolve('.'), out, target,
  prior: { path: priorPath, sha256: hashFile(priorPath) }, cacheSource: dirname(dirname(prior.cargoOutputExecutable)),
  sourceHashes, priorDrift, addedSources, versions,
  protectedHashes: Object.fromEntries(protectedPaths.map(p => [p, hashFile(p)])),
  compileEnvironmentHashes: Object.fromEntries(['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'CC', 'CXX', 'CFLAGS', 'CXXFLAGS']
    .map(k => [k, process.env[k] === undefined ? null : createHash('sha256').update(process.env[k]!).digest('hex')])),
  command: ['cargo', 'build', '--locked', '--offline', '--release', '-p', 'ai-game-runtime', '--bin', 'game-runtime',
    '-p', 'ai-game-player', '--bin', 'ai-game-player', '--target-dir', target, '--message-format=json-render-diagnostics'],
  expectedExecutables: ['game-runtime', 'ai-game-player'],
  liveWorkloadGuard: 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json',
  expectedProfile: { optLevel: '3', test: false, debugAssertions: false, overflowChecks: false },
  scope: 'Isolated ordinary Release runtime and Player, unchanged Cargo profile, byte-verified copied cache. No installation/publication or replacement of canonical/debug/historical binaries. Build only; SDK and performance admission require subsequent original workloads.',
  qualification: 'NOT_RUN', formalAdmission: false, productEdited: false, buildsStarted: 0,
};
writeFileSync(join(out, 'contract.json'), JSON.stringify(contract, null, 2) + '\n');
console.log(JSON.stringify({ out, sourceInputs: Object.keys(sourceHashes).length, priorDrift: priorDrift.length,
  addedSources: addedSources.length, buildsStarted: 0, qualification: 'NOT_RUN' }));
