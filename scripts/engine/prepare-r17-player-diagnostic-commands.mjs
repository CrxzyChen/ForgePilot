import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import { build as dependencyBuild } from 'esbuild';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { hashFile, readJson } from './evidence.ts';

const profilePath = 'docs/testing/R17-COST-COMMANDS-v1.json';
const profile = readJson(profilePath), prior = readJson(profile.baselineDelivery);
const parent = resolve('artifacts/engine-functional/r17-mcp-output-native'); mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'prepared-')), app = join(out, 'app'); mkdirSync(app);
const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]);
const oldHashes = new Map(Object.entries({ ...prior.sources, ...prior.copied, ...prior.hashes }).map(([p, h]) => [resolve(p), h]));
const copied = {};
for (const name of ['bin', 'assets', 'schemas', 'templates', 'third-party', 'package.json']) {
  const source = join(prior.applicationRoot, name);
  for (const p of name === 'package.json' ? [source] : files(source)) {
    assert.equal(hashFile(p), oldHashes.get(resolve(p)), p); copied[p] = hashFile(p);
  }
  cpSync(source, join(app, name), { recursive: true });
}
// Install the current tested native runtime only in this isolated delivery.
cpSync('target/debug/game-runtime.exe', join(app, 'bin/game-runtime.exe'));
cpSync('target/debug/ai-game-player.exe', join(app, 'bin/ai-game-player.exe'));
// Reuse only the launcher binary whose exact Rust inputs still match its receipt.
for (const p of ['crates/engine-mcp/src/main.rs', 'crates/engine-mcp/Cargo.toml']) assert.equal(hashFile(p), oldHashes.get(resolve(p)), p);
const entries = [
  ['player-diagnostic-worker', 'studio/workspace/player-diagnostic-worker.ts', 'worker.js'],
  ['import-preview-worker', 'studio/model/model-import-preview-worker.ts', 'worker.js'],
  ['engine-mcp', 'studio/server/engine-mcp-server.ts', 'server.js'],
  ['native-session-worker', 'studio/workspace/runtime-session-worker.ts', 'worker.js'],
  ['compute-service', 'studio/workspace/compute-service-host.ts', 'host.js'],
  ['changeset-preview-worker', 'studio/workspace/changesets/preview-worker.ts', 'worker.js'],
  ['workspace-lock-worker', 'studio/workspace/workspace-write-lock-worker.ts', 'worker.js'],
];
const deps = await dependencyBuild({ entryPoints: entries.map(e => e[1]), bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const runtime = prior.runtimeExecutable;
const sources = Object.fromEntries([...new Set([process.argv[1], 'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v1.json', 'target/debug/ai-game-player.exe', 'target/debug/game-runtime.exe', ...nativeRuntimeEvidenceSources(), profilePath, profile.baselineDelivery, 'scripts/build-electron.mjs', 'scripts/mikktspace-bundle-plugin.mjs', 'studio/electron/engine-mcp-launch.ts', 'crates/engine-mcp/src/main.rs', 'crates/engine-mcp/Cargo.toml', 'package-lock.json', ...Object.keys(deps.metafile.inputs), ...files(resolve('node_modules/typescript')), ...files(resolve('node_modules/electron/dist'))])].map(p => [p, hashFile(p)]));
writeFileSync(join(out, 'prebuild.json'), JSON.stringify({ sources, copied, entries, actorStarted: false }, null, 2));
for (const [directory, entry, name] of entries) await build({ configFile: false, logLevel: 'error', plugins: [mikktspaceBundlePlugin()], build: { outDir: join(app, 'dist/electron', directory), emptyOutDir: true, target: 'node22', sourcemap: true, lib: { entry: resolve(entry), formats: ['es'], fileName: () => name }, rolldownOptions: { external: id => id === 'electron' || id === 'typescript' || id.startsWith('node:') } } });
const versions = JSON.parse(execFileSync(runtime, ['-p', 'JSON.stringify(process.versions)'], { windowsHide: true, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '', NODE_PATH: '' }, timeout: 15000 }));
assert.deepEqual(versions, prior.runtimeVersions);
for (const [p, h] of Object.entries({ ...sources, ...copied })) assert.equal(hashFile(p), h, p);
const result = { identity: 'r17-player-diagnostic-commands-delivery/1', status: 'PREPARED_NOT_MEASURED', applicationRoot: app, runtimeExecutable: runtime, runtimeVersions: versions, sources, copied, hashes: Object.fromEntries(files(app).map(p => [p, hashFile(p)])), installed: false, activeClientReplaced: false, qualification: 'NOT_RUN', formalAdmission: false };
const path = join(out, 'prepared.json'); writeFileSync(path, JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify({ prepared: path, bindings: Object.keys(sources).length }));



