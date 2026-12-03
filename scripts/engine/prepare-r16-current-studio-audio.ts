import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { hashFile } from './evidence.ts';

const priorPath = resolve(
  'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json',
);
const prior = JSON.parse(readFileSync(priorPath, 'utf8'));
assert.equal(prior.status, 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
for (const [p, h] of Object.entries(prior.sourceHashes))
  assert.equal(hashFile(p), h, p);
assert.equal(hashFile(prior.executable), prior.executableSha256);
const parent = resolve('artifacts/engine-functional/r16-current-studio-audio');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'prepared-'));
const target = resolve(
  'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/cargo-target',
);
const original = resolve('scripts/engine/check-r16-public-audio2-studio.ts');
let collector = readFileSync(original, 'utf8');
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
  `const bindingPath = process.argv[3]!;
const binding = JSON.parse(readFileSync(bindingPath, 'utf8')) as {status:string; binaries:Record<string,string>; sourceHashes:Record<string,string>; runtime:string; player:string; ui:string};
assert.equal(binding.status, 'PASS_CURRENT_PRIVATE_HOST_BINARIES');
for (const [path, hash] of Object.entries({...binding.sourceHashes,...binding.binaries})) assert.equal(hashFile(path),hash,path);`,
);
replace(
  "'artifacts/engine-functional/r16-public-audio2-studio'",
  "'artifacts/engine-functional/r16-current-studio-audio-collection'",
);
replace(
  "worldRuntimePath: resolve('target/debug/game-runtime.exe')",
  'worldRuntimePath: binding.runtime',
);
replace(
  "playerExecutablePath: resolve('target/debug/ai-game-player.exe')",
  'playerExecutablePath: binding.player',
);
replace(
  '    rust.report,',
  '    bindingPath,\n    ...Object.keys(binding.sourceHashes),',
);
replace(
  '    ...Object.keys(rust.binaries),',
  '    ...Object.keys(binding.binaries),',
);
replace("    'target/debug/ui-runtime-v2.exe',", '    binding.ui,');
replace("    'public-audio2-studio',", "    'current-public-audio2-studio',");
replace(
  'ORDINARY_STUDIO_WORKER_PUBLICATION_NOT_RENDERER_DEVICE_OR_PERFORMANCE',
  'CURRENT_PRIVATE_RELEASE_STUDIO_WORKER_PUBLICATION_NOT_WINDOW_DEVICE_OR_PERFORMANCE',
);
replace("from '../../studio/", "from '../../../../studio/", 3);
replace("import('../../studio/", "import('../../../../studio/", 2);
replace(
  "from './evidence.ts'",
  "from '../../../../scripts/engine/evidence.ts'",
);
const collectorPath = join(out, 'collector.ts');
writeFileSync(collectorPath, collector);
const methodPath = join(out, 'method.json');
writeFileSync(
  methodPath,
  JSON.stringify(
    {
      identity: 'r16-current-studio-audio-method/1',
      original,
      originalSha256: hashFile(original),
      collector: collectorPath,
      collectorSha256: hashFile(collectorPath),
      patches,
      preservation:
        'All four original case bodies, IDs, assertions and cleanup retained byte-for-byte. Only private current build admission, executable paths, output identity and import paths change.',
      scope:
        'Current Studio control and real native Worker/process publication; no Electron renderer, audible device or performance qualification.',
      qualification: 'NOT_RUN',
      formalAdmission: false,
    },
    null,
    2,
  ),
);
const sources = {
  ...prior.sourceHashes,
  ...Object.fromEntries(
    [
      process.argv[1]!,
      original,
      priorPath,
      collectorPath,
      methodPath,
      'scripts/engine/build-r16-current-studio-audio.py',
    ].map((p) => [resolve(p), hashFile(p)]),
  ),
};
const spec = {
  identity: 'r16-current-studio-audio-build/1',
  status: 'FROZEN_BEFORE_BUILD',
  root: resolve('.'),
  out,
  target,
  priorPath,
  command: [
    'cargo',
    'build',
    '--locked',
    '--offline',
    '--release',
    '-p',
    'ai-game-runtime',
    '-p',
    'ai-game-ui-host',
    '--bin',
    'game-runtime',
    '--bin',
    'ui-runtime-v2',
    '--target-dir',
    target,
    '--message-format=json-render-diagnostics',
  ],
  sourceHashes: sources,
  protectedHashes: prior.protectedHashes,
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
  player: prior.executable,
  playerSha256: prior.executableSha256,
  method: methodPath,
  scope:
    'Reuse the source-current private Cargo dependency target from the prior Player build; compile actual new game-runtime and ui-runtime-v2 Release binaries, then copy immutable executables into this new owned directory. No canonical build output replacement, installation or original Rust-suite claim.',
  qualification: 'NOT_RUN',
  formalAdmission: false,
};
writeFileSync(join(out, 'contract.json'), JSON.stringify(spec, null, 2));
console.log(
  JSON.stringify({
    root: out,
    sources: Object.keys(sources).length,
    target,
    status: spec.status,
  }),
);
