import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile } from './evidence.ts';

const parent = resolve('artifacts/engine-functional/r16-current-public-audio');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'prepared-')),
  target = join(out, 'cargo-target');
mkdirSync(target);
const original = resolve('scripts/engine/check-r16-public-audio2-delivery.ts');
const before = readFileSync(original, 'utf8');
let collector = before;
const patches: Array<{ before: string; after: string; count: number }> = [];
function replace(before: string, after: string, count = 1) {
  assert.equal(collector.split(before).length - 1, count, before);
  collector = collector.replaceAll(before, after);
  patches.push({ before, after, count });
}
replace(
  "import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';",
  '',
);
replace(
  'const rust = verifiedRustRegression();',
  `const buildPath = process.argv[2]!;
const binding = JSON.parse(readFileSync(buildPath, 'utf8')) as {status:string; executable:string; executableSha256:string; sourceHashes:Record<string,string>};
assert.equal(binding.status, 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
for (const [path, hash] of Object.entries(binding.sourceHashes)) assert.equal(hashFile(path), hash, path);
assert.equal(hashFile(binding.executable), binding.executableSha256);`,
);
replace(
  "'artifacts/engine-functional/r16-public-audio2-delivery'",
  "'artifacts/engine-functional/r16-current-public-audio-delivery'",
);
replace(
  "copyFileSync('target/debug/ai-game-player.exe', binary);",
  'copyFileSync(binding.executable, binary);',
);
replace(
  "rust.binaries['target/debug/ai-game-player.exe']",
  'binding.executableSha256',
);
replace(
  '  rust.report,',
  '  buildPath,\n  ...Object.keys(binding.sourceHashes),',
);
replace("  'public-audio2-delivery',", "  'current-public-audio2-delivery',");
replace(
  'PUBLIC_COMPILER_SDK_PLAYER_ADMISSION_NOT_HOST_WINDOW_OR_PERFORMANCE_QUALIFICATION',
  'CURRENT_COMPILER_SDK_PRIVATE_RELEASE_PLAYER_ADMISSION_NOT_ORIGINAL_RUST_WINDOW_OR_PERFORMANCE',
);
replace(
  "from './audio2-public-fixture.ts'",
  "from '../../../../scripts/engine/audio2-public-fixture.ts'",
);
replace(
  "from './evidence.ts'",
  "from '../../../../scripts/engine/evidence.ts'",
);
replace(
  "from '../r10/native-runtime-sources.ts'",
  "from '../../../../scripts/r10/native-runtime-sources.ts'",
);
replace("from '../../studio/", "from '../../../../studio/", 5);
const collectorPath = join(out, 'collector.ts');
writeFileSync(collectorPath, collector);
const methodPath = join(out, 'method.json');
writeFileSync(
  methodPath,
  JSON.stringify(
    {
      identity: 'r16-current-public-audio-method/1',
      original,
      originalSha256: hashFile(original),
      collector: collectorPath,
      collectorSha256: hashFile(collectorPath),
      patches,
      preserved:
        'All six original public delivery case bodies, identities and assertions retained exactly. Only import paths, output namespace and current private Release build admission replace the historical whole Rust ledger/debug binary selection.',
      scope:
        'Current source/installed SDK, headless package admission and three-tick guest observations. No original Rust suite, live host, device, GPU, window, acoustic or performance claim.',
      qualification: 'NOT_RUN',
      formalAdmission: false,
    },
    null,
    2,
  ),
);
const inventory = nativeRuntimeEvidenceSources();
const sources = [
  ...new Set([
    ...inventory,
    process.argv[1]!,
    original,
    collectorPath,
    methodPath,
    'scripts/engine/build-r16-current-release-player-source.py',
  ]),
];
const protectedPaths = [
  'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
  'lib/roadmap.ts',
  'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
  'docs/design/R16-PUBLIC-AUDIO2-DELIVERY-CONTRACT.json',
  'docs/testing/ROUND-16-CRITERIA.md',
  'target/debug/ai-game-player.exe',
  'target/release/ai-game-player.exe',
];
const spec = {
  identity: 'r16-current-private-release-player-source-build/1',
  status: 'FROZEN_BEFORE_BUILD',
  root: resolve('.'),
  out,
  target,
  command: [
    'cargo',
    'build',
    '--locked',
    '--offline',
    '--release',
    '-p',
    'ai-game-player',
    '--bin',
    'ai-game-player',
    '--target-dir',
    target,
    '--message-format=json-render-diagnostics',
  ],
  versions: {
    node: process.version,
    cargo: execFileSync('cargo', ['--version'], {
      encoding: 'utf8',
      windowsHide: true,
    }).trim(),
    rustc: execFileSync('rustc', ['-Vv'], {
      encoding: 'utf8',
      windowsHide: true,
    }).trim(),
  },
  compileEnvironmentHashes: Object.fromEntries(
    [
      'RUSTFLAGS',
      'CARGO_ENCODED_RUSTFLAGS',
      'CC',
      'CXX',
      'CFLAGS',
      'CXXFLAGS',
    ].map((k) => [
      k,
      process.env[k] === undefined
        ? null
        : createHash('sha256').update(process.env[k]!).digest('hex'),
    ]),
  ),
  sourceHashes: Object.fromEntries(
    sources.map((p) => [resolve(p), hashFile(p)]),
  ),
  protectedHashes: Object.fromEntries(
    protectedPaths.map((p) => [p, hashFile(p)]),
  ),
  expectedExecutable: join(target, 'release', 'ai-game-player.exe'),
  expectedProfile: {
    optLevel: '3',
    test: false,
    debugAssertions: false,
    overflowChecks: false,
  },
  method: methodPath,
  scope:
    'Fresh private Release build for current public audio regression. Prior build contains ten changed source bindings; no blanket extension exemptions or historical PASS reuse. Public binaries and formal status protected at the active v2 revision.',
  qualification: 'NOT_RUN',
  formalAdmission: false,
};
writeFileSync(join(out, 'contract.json'), JSON.stringify(spec, null, 2));
console.log(
  JSON.stringify({
    root: out,
    collector: collectorPath,
    sources: sources.length,
    status: spec.status,
  }),
);
