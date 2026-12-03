import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { GAME_SDK, assertGameSdkProject } from '../../studio/compiler/game-sdk-contract.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [path, hash] of Object.entries(config.inputs)) assert.equal(digest(path), hash, path);
const put = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const template = JSON.parse(readFileSync('templates/sdk/template.json', 'utf8'));
assert.equal(template.id, 'core:game-sdk');
assert.equal(template.version, '2.0.0-preview.10');
const wav = Buffer.alloc(60);
wav.write('RIFF'); wav.writeUInt32LE(52, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(16, 40);
const sourceHash = createHash('sha256').update(wav).digest('hex');
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(config.output, 'manager'), engineVersion: '0.4.0-preview.1' });
const projects = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
  const created = manager.createProject({ parentDirectory: config.output, directoryName: preset, name: 'Original audio package ' + preset, preset, runtimeSdk: 'game-sdk', initializeGit: false });
  const root = created.root;
  manager.closeProject();
  assert(created.manifest.templates.some(t => t.id === template.id && t.version === template.version));
  assert.equal(digest(join(root, 'scripts/game-sdk.d.ts')), digest('sdk/game-sdk/game-sdk.d.ts'));
  const path = join(root, 'scripts/runtime.json');
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  manifest.resource_catalog = 'assets/native-resources.json';
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(join(root, 'assets/tone.wav'), wav, { flag: 'wx' });
  put(join(root, 'assets/native-resources.json'), { version: 'native-resource-catalog/2', resources: [{ id: 'fixture:tone', kind: 'audio', projectPath: 'assets/tone.wav', sourceHash }] });
  assertGameSdkProject(root);
  const prepared = prepareNativePlayerPackage(root, { id: 'fixture:audio', name: 'Audio', version: '1' }, manifest.scene, '0.4.0-preview.1');
  assert.equal(prepared.payload.sdkVersion, 'game-sdk/2');
  assert.equal(prepared.payload.runtime.native.version, 'native-player/5');
  assert.deepEqual(prepared.reachability.assets, ['assets/tone.wav']);
  const exported = join(config.output, preset + '.json');
  put(exported, prepared.payload);
  projects.push({ preset, root, exported, manifestVersion: manifest.version, installedTemplates: created.manifest.templates,
    installedSdkDeclaration: { path: join(root, 'scripts/game-sdk.d.ts'), sha256: digest(join(root, 'scripts/game-sdk.d.ts')) },
    publicPackageSchema: prepared.payload.schemaVersion, sdkVersion: prepared.payload.sdkVersion, nativeEnvelope: 'native-player/5' });
}
const preservation = retainedRustAssertions();
const leaves = ['native_audio_decode_real_package_verifier', 'native_audio_catalog_consumes_ordinary_packages'];
const proof = preservation.proof.filter(p => leaves.some(leaf => p.originId.endsWith('::' + leaf + '::1')));
assert.equal(proof.length, 2); assert(proof.every(p => p.beforeHash === p.afterHash));
const generatedFiles = {};
function walk(path) {
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const file = join(path, entry.name);
    assert(!entry.isSymbolicLink());
    if (entry.isDirectory()) walk(file); else generatedFiles[file] = digest(file);
  }
}
walk(config.output);
for (const [path, hash] of Object.entries(config.inputs)) assert.equal(digest(path), hash, path);
put(join(config.output, 'producer-result.json'), { identity: 'r16-fresh-original-audio-exports/1', status: 'PASS_FRESH_CURRENT_SDK_COMPILER_EXPORTS_ONLY',
  projects, template, gameSdk: GAME_SDK, wavBytes: wav.length, wavSourceHash: sourceHash, proof,
  originalTestIdentities: preservation.originalTests, retainedMacroAssertions: preservation.retainedMacroAssertions,
  generatedFiles, inputHashes: config.inputs, historicalProjectCopied: false, currentCompilerAdmissionObserved: true,
  actualNativePlayback: 'NOT_RUN', physicalSecondOutput: 'DEFERRED_NOT_RUN', formalAdmission: false, qualification: 'NOT_RUN' });
console.log(JSON.stringify({ status: 'PASS_FRESH_CURRENT_SDK_COMPILER_EXPORTS_ONLY', projects: projects.map(p => ({preset:p.preset, manifest:p.manifestVersion, native:p.nativeEnvelope})), proofMacros: proof.reduce((n,p) => n+p.assertions,0) }));
