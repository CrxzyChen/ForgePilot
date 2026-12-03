import assert from 'node:assert/strict';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { build as viteBuild } from 'vite';
import { build as dependencyBuild } from 'esbuild';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';

const base = resolve('artifacts/engine-functional/r17-bundled-review-control');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'prepared-'));
const electron = join(out, 'dist/electron');
const entries = [
  ['engine-mcp', 'studio/server/engine-mcp-server.ts', 'server.js'],
  ['compute-service', 'studio/workspace/compute-service-host.ts', 'host.js'],
  [
    'changeset-preview-worker',
    'studio/workspace/changesets/preview-worker.ts',
    'worker.js',
  ],
  [
    'workspace-lock-worker',
    'studio/workspace/workspace-write-lock-worker.ts',
    'worker.js',
  ],
];
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const deps = await dependencyBuild({
  entryPoints: entries.map((e) => e[1]),
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  write: false,
  outdir: join(out, 'unused'),
  metafile: true,
  logLevel: 'silent',
});
const sources = Object.fromEntries(
  [
    ...new Set([
      process.argv[1],
      'docs/design/R17-BUNDLED-COMPLETE-REVIEW-CONTRACT-v2.json',
      'scripts/build-electron.mjs',
      'scripts/package-studio-windows.mjs',
      'scripts/mikktspace-bundle-plugin.mjs',
      'package-lock.json',
      ...Object.keys(deps.metafile.inputs),
    ]),
  ].map((p) => [p, sha(p)]),
);
writeFileSync(
  join(out, 'preparation.json'),
  JSON.stringify(
    {
      version: 'r17-private-bundled-review-control/2',
      sources,
      entries,
      actorStarted: false,
      rationale:
        'Same Vite Node target, external modules, plugin and normal .js worker branch as ordinary Studio build. Includes all four required control entries and the fixed-function project mutex worker. Isolated native binaries; no installation or active client replacement.',
      historicalPriorMissingMutexFailure:
        'artifacts/engine-functional/R17/P88-01-bundled-source-parity/run-QxZKXo/result.json',
      semanticBudgetMs: 1000,
      sourceModeFailurePreserved:
        'artifacts/engine-functional/r17-authoring-baseline/prepared-cO2Dry/raw-samples.json',
    },
    null,
    2,
  ) + '\n',
);
const buildTimes = [];
for (const [directory, entry, name] of entries) {
  const start = performance.now();
  await viteBuild({
    configFile: false,
    logLevel: 'error',
    plugins: [mikktspaceBundlePlugin()],
    build: {
      outDir: join(electron, directory),
      emptyOutDir: true,
      target: 'node22',
      sourcemap: true,
      lib: { entry: resolve(entry), formats: ['es'], fileName: () => name },
      rolldownOptions: {
        external: (id) =>
          id === 'electron' || id === 'typescript' || id.startsWith('node:'),
      },
    },
  });
  buildTimes.push({ entry, ms: performance.now() - start });
}
mkdirSync(join(out, 'bin'));
// The normal installed package explicitly selects ESM for its .js entries.
// Include that existing delivery metadata in this private launch as well.
assert.match(
  readFileSync('scripts/package-studio-windows.mjs', 'utf8'),
  /type: 'module'/,
);
writeFileSync(
  join(out, 'package.json'),
  JSON.stringify(
    { private: true, type: 'module', name: 'r17-owned-control-diagnostic' },
    null,
    2,
  ) + '\n',
);
const nativeBindingPath =
  'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json';
const nativeBinding = JSON.parse(readFileSync(nativeBindingPath, 'utf8'));
assert.equal(sha(nativeBinding.executable), nativeBinding.executableSha256);
for (const [p, hash] of Object.entries(nativeBinding.sourceHashes)) {
  if (resolve(p) === resolve('studio/contracts/commands/changesets.ts'))
    continue;
  assert.equal(sha(p), hash, p);
}
sources[nativeBindingPath] = sha(nativeBindingPath);
for (const name of [
  'kernelctl.exe',
  'game-runtime.exe',
  'ai-game-player.exe',
  'studio-compute-guard.exe',
]) {
  const source =
    name === 'ai-game-player.exe'
      ? nativeBinding.executable
      : resolve('target/debug', name);
  const target = join(out, 'bin', name);
  copyFileSync(source, target);
  assert.equal(sha(target), sha(source));
  sources[source] = sha(source);
}
const filesBelow = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? filesBelow(join(directory, e.name))
      : [join(directory, e.name)],
  );
for (const [p, hash] of Object.entries(sources)) assert.equal(sha(p), hash, p);
const artifacts = [
  ...filesBelow(electron),
  ...filesBelow(join(out, 'bin')),
  join(out, 'preparation.json'),
  join(out, 'package.json'),
];
const config = {
  version: 'r17-bundled-authoring-launch/1',
  root: out,
  server: join(electron, 'engine-mcp/server.js'),
  files: artifacts,
  hashes: Object.fromEntries(artifacts.map((p) => [p, sha(p)])),
  sources,
  buildTimes,
  env: {
    AIGAME_STUDIO_KERNEL_CLI: join(out, 'bin/kernelctl.exe'),
    AIGAME_STUDIO_WORLD_RUNTIME: join(out, 'bin/game-runtime.exe'),
    AIGAME_STUDIO_GAME_RUNTIME: join(out, 'bin/ai-game-player.exe'),
    AIGAME_STUDIO_UI_FONT: resolve(
      'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
    ),
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'service-records'),
  },
  installed: false,
  activeClientReplaced: false,
  qualification: 'NOT_RUN',
};
const configPath = join(out, 'launch.json');
writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
console.log(
  JSON.stringify({ launch: configPath, buildTimes, actorStarted: false }),
);
