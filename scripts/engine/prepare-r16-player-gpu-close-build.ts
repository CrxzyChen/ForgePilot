import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile } from './evidence.ts';

const parent = resolve('artifacts/engine-functional/r16-player-gpu-close-build');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'prepared-'));
const target = join(out, 'cargo-target');
mkdirSync(target);
const sources = [...new Set([...nativeRuntimeEvidenceSources(),
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  'third-party/noto-sans-sc/NotoSansSC.ttf', 'third-party/noto-sans-sc/OFL.txt',
  process.argv[1]!, 'scripts/engine/build-r16-current-release-player-source.py',
  'docs/testing/R16-PLAYER-GPU-CLOSE-PROFILE-v1.json',
  'artifacts/engine-functional/r16-player-gpu-close-baseline/run-lfxlgftl/result.json',
])];
const protectedPaths = ['target/debug/ai-game-player.exe', 'target/release/ai-game-player.exe',
  'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/current-release-player.exe'].filter(existsSync);
const spec = {
  identity: 'r16-current-private-release-player-source-build/1', status: 'FROZEN_BEFORE_BUILD',
  root: resolve('.'), out, target,
  command: ['cargo', 'build', '--locked', '--offline', '--release', '-p', 'ai-game-player',
    '--bin', 'ai-game-player', '--target-dir', target, '--message-format=json-render-diagnostics'],
  versions: {
    cargo: execFileSync('cargo', ['--version'], { encoding: 'utf8', windowsHide: true }).trim(),
    rustc: execFileSync('rustc', ['-Vv'], { encoding: 'utf8', windowsHide: true }).trim(), node: process.version,
  },
  sourceHashes: Object.fromEntries(sources.map(p => [resolve(p), hashFile(p)])),
  protectedHashes: Object.fromEntries(protectedPaths.map(p => [resolve(p), hashFile(p)])),
  compileEnvironmentHashes: Object.fromEntries(['RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'CC', 'CXX', 'CFLAGS', 'CXXFLAGS'].map(k => [k,
    process.env[k] === undefined ? null : createHash('sha256').update(process.env[k]!).digest('hex')])),
  expectedExecutable: join(target, 'release', 'ai-game-player.exe'),
  productSourceChanged: true, qualification: 'NOT_RUN', formalAdmission: false,
  scope: 'Fresh isolated locked offline Release Player build for GPU explicit-close observation. Includes all three embedded font/license inputs. Existing canonical and prior evidence binaries remain byte-identical. Compilation is not runtime or performance acceptance.',
};
writeFileSync(join(out, 'contract.json'), JSON.stringify(spec, null, 2) + '\n');
console.log(JSON.stringify({ out, sourceInputs: sources.length, protectedBinaries: protectedPaths.length }));
