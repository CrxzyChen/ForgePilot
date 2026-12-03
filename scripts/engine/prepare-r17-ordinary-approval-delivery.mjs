import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { hashFile, readJson } from './evidence.ts';
import { walk } from '../r10/architecture-inventory.ts';

const priorPath = 'artifacts/engine-functional/r17-current-mixed-remainder/prepared-nnd0dhb1/prepared.json';
const prior = readJson(priorPath);
const base = resolve('artifacts/engine-functional/r17-ordinary-approval-isolation');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'delivery-')), app = join(out, 'app');
mkdirSync(app);
const copied = {};
// Reuse only unchanged resources and native bytes. Every Studio bundle is rebuilt.
for (const [path, hash] of Object.entries(prior.hashes)) {
  const rel = relative(prior.applicationRoot, path).replaceAll('\\', '/');
  assert(!rel.startsWith('../'));
  if (rel.startsWith('dist/')) continue;
  assert.equal(hashFile(path), hash, path);
  copied[path] = hash;
}
for (const name of ['assets', 'bin', 'schemas', 'sdk', 'target', 'templates', 'third-party', 'package.json']) {
  cpSync(join(prior.applicationRoot, name), join(app, name), { recursive: true });
}
// The production MCP launcher chooses bin when present. The source authority
// actor and its private bundled counterpart use these identical authoring bytes.
for (const name of ['kernelctl', 'game-runtime', 'ai-game-player', 'studio-compute-guard', 'ui-runtime-v2']) {
  const path = resolve('target/debug', name + '.exe');
  copied[path] = hashFile(path);
  cpSync(path, join(app, 'bin', name + '.exe'));
}
for (const [path, hash] of Object.entries(prior.sources)) {
  if (/[/\\](?:crates|vendor|\.cargo)[/\\]/u.test(resolve(path)) || /[/\\](?:Cargo\.(?:toml|lock)|rust-toolchain\.toml)$/u.test(resolve(path))) {
    assert.equal(hashFile(path), hash, path); copied[path] = hash;
  }
}
const sources = Object.fromEntries([...new Set([
  ...['studio', 'sdk', 'schemas', 'templates', 'assets', 'third-party'].flatMap(dir => walk(dir)),
  process.argv[1], priorPath, 'package.json', 'package-lock.json',
  'scripts/build-electron.mjs', 'scripts/mikktspace-bundle-plugin.mjs', 'scripts/copy-installed-authoring-fixtures.mjs',
  'docs/design/R17-ORDINARY-APPROVAL-ISOLATION-v1.json',
  'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
  prior.runtimeExecutable,
])].map(path => [path, hashFile(path)]));
writeFileSync(join(out, 'prebuild.json'), JSON.stringify({ sources, copied }, null, 2));
console.log(JSON.stringify({ out, status: 'BUILDING_PRIVATE_CURRENT_STUDIO' }));
const child = spawn(process.execPath, ['scripts/build-electron.mjs'], {
  windowsHide: true, env: { ...process.env, AIGAME_STUDIO_BUILD_OUTPUT: join(app, 'dist/electron') },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let stdout = '', stderr = '';
child.stdout.on('data', b => { stdout += b; writeFileSync(join(out, 'build.stdout.txt'), stdout); });
child.stderr.on('data', b => { stderr += b; writeFileSync(join(out, 'build.stderr.txt'), stderr); });
const exitCode = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); });
writeFileSync(join(out, 'build-process.json'), JSON.stringify({ exitCode, command: [process.execPath, 'scripts/build-electron.mjs'], installed: false }, null, 2));
assert.equal(exitCode, 0, stderr.slice(-6000));
for (const [path, hash] of Object.entries({ ...sources, ...copied })) assert.equal(hashFile(path), hash, path);
const path = join(out, 'prepared.json');
writeFileSync(path, JSON.stringify({ status: 'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY', applicationRoot: app,
  runtimeExecutable: prior.runtimeExecutable, sources, copied,
  hashes: Object.fromEntries(walk(app).map(path => [path, hashFile(path)])),
  scope: 'All Studio bundles rebuilt because the changed shared registry is embedded in several workers and MCP. Native binaries and resources reused with unchanged hashes; no new native qualification.',
  installed: false, activeClientReplaced: false, qualification: 'NOT_RUN', formalAdmission: false }, null, 2) + '\n');
console.log(JSON.stringify({ path, status: 'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY' }));
