import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';

const sourcePath = process.argv[2];
assert(sourcePath, 'Provide a current ordinary resource UI build receipt');
const source = readJson(sourcePath);
assert.equal(source.status, 'PASS');
assert.equal(source.failures.length + source.skips.length + source.changedInputs.length, 0);
for (const [path, hash] of Object.entries(source.hashes)) assert.equal(hashFile(path), hash, path);
const sourceConfigPath = Object.keys(source.artifactHashes).find(path => path.endsWith('config.json'));
assert(sourceConfigPath);
assert.equal(hashFile(sourceConfigPath), source.artifactHashes[sourceConfigPath]);
const fixtureIndex = process.argv.indexOf('--fixture');
const fixturePath = fixtureIndex < 0 ? null : process.argv[fixtureIndex + 1];
assert(fixtureIndex < 0 || fixturePath);
const originalConfig = readJson(sourceConfigPath);
const fixtureConfig = fixturePath ? readJson(fixturePath) : originalConfig;
// Reuse immutable proposal fixtures with a newly verified ordinary UI build.
for(const name of ['kernelctl','game-runtime','studio-compute-guard','ai-game-player'])
  assert.equal(hashFile(join(fixtureConfig.appRoot,'target/debug',name+'.exe')),hashFile(join(originalConfig.appRoot,'target/debug',name+'.exe')),name);
const config = {...fixtureConfig,appRoot:originalConfig.appRoot};
for (const [path, hash] of Object.entries(config.fixtureSources ?? {})) assert.equal(hashFile(path), hash, path);
const buildArtifacts = Object.keys(source.artifactHashes).filter(path => resolve(path).startsWith(resolve(config.appRoot) + '\\'));
assert(buildArtifacts.length > 10);
for (const path of buildArtifacts) assert.equal(hashFile(path), source.artifactHashes[path], path);
const parent = resolve('artifacts/engine-functional/r17-workbench-glb-review');
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')), root = join(out, 'project');
cpSync(config.root, root, { recursive: true });
const configPath = join(out, 'config.json');
writeFileSync(configPath, JSON.stringify({ ...config, out, root }, null, 2));
const fingerprint = workspaceFingerprint(root);
const probe = resolve('scripts/engine/r17-workbench-glb-review-probe.mjs');
const electron = createRequire(import.meta.url)('electron');
const artifacts = [configPath];
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-workbench-glb-review', process.argv.includes('--baseline') ? 'BASELINE' : 'SCOPED_GLB_ENTRY_AND_FRAME', [{
  id: 'real-electron-exact-glb-shape-entry',
  async run() {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [probe, configPath], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', bytes => stdout += bytes); child.stderr.on('data', bytes => stderr += bytes);
    const timer = setTimeout(() => child.kill(), 60000);
    const exitCode = await new Promise((resolve, reject) => { child.once('close', resolve); child.once('error', reject); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exitCode, stdout, stderr }, null, 2));
    artifacts.push(...['process.json', 'ui-result.json', 'shape.png', 'dom.txt'].map(name => join(out, name)));
    artifacts.push(...readdirSync(out).filter(name=>name.startsWith('model-')&&name.endsWith('.png')).map(name=>join(out,name)));
    assert.equal(workspaceFingerprint(root), fingerprint);
    const ui = readJson(join(out, 'ui-result.json'));
    assert.deepEqual(ui.errors, []); assert.equal(ui.cases.length, 1);
    assert.equal(exitCode, 0, JSON.stringify(ui));
    assert.equal(ui.status, 'PASS'); assert(ui.cases.every(item => item.status === 'PASS'));
    assert.equal(ui.interactionCases.length,config.prepared[0].beforeHash?8:5);assert(ui.interactionCases.every(item=>item.status==='PASS'));
    return { ...ui, sourceUnchanged: true };
  },
}], [process.argv[1], probe, sourcePath, configPath, ...(fixturePath ? [fixturePath, ...Object.keys(config.fixtureSources)] : []), electron, process.execPath, 'package-lock.json', 'docs/design/R17-WORKBENCH-GLB-REVIEW-CONTRACT-v1.json', ...Object.keys(source.hashes).filter(path => path.replaceAll('\\', '/').startsWith('studio/')), ...buildArtifacts], () => artifacts);
