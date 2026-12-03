import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSpaceResourceDeliveryFixture } from './space-resource-delivery-fixture.ts';
import { createSceneSaveFixture } from './scene-save-fixture.ts';
import { assertGameSdkProject } from '../../studio/compiler/game-sdk-contract.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [path, hash] of Object.entries(config.inputs)) assert.equal(digest(path), hash, path);
const fixtures = [createSpaceResourceDeliveryFixture(config.output), createSceneSaveFixture(config.output)];
const projects = fixtures.map((fixture, index) => {
  assertGameSdkProject(fixture.root);
  const project = JSON.parse(readFileSync(join(fixture.root, 'project.aigame.json'), 'utf8'));
  assert(project.templates.some(t => t.id === 'core:game-sdk' && t.version === '2.0.0-preview.10'));
  assert.equal(digest(join(fixture.root, 'scripts/game-sdk.d.ts')), digest('sdk/game-sdk/game-sdk.d.ts'));
  const pkg = JSON.parse(readFileSync(fixture.packagePath, 'utf8'));
  assert.equal(pkg.sdkVersion, 'game-sdk/2');
  if (index === 0) {
    assert.equal(pkg.runtime.native.version, 'native-player/9');
    assert.equal(pkg.scene.objects.length, 1024);
    assert.equal(pkg.runtime.native.resources.filter(r => r.kind === 'mesh').length, 4);
    assert.equal(pkg.runtime.native.resources.filter(r => r.kind === 'image').length, 8);
  } else {
    assert.equal(pkg.scene.objects.length, 256);
    assert.equal(Object.keys(pkg.runtime.native.scene_catalog).length, 3);
    assert.equal(fixture.frames.length, 600);
    for (const scene of Object.values(pkg.runtime.native.scene_catalog)) assert.equal(scene.scene.objects.length, 256);
    writeFileSync(join(config.output, 'r13-frames.json'), JSON.stringify(fixture.frames.map(frame => frame.map(input => ({action:input.action,value:input.value})))) + '\n', {flag:'wx'});
  }
  return {root:fixture.root, package:fixture.packagePath, installedTemplates:project.templates,
    installedSdkDeclaration:{path:join(fixture.root,'scripts/game-sdk.d.ts'),sha256:digest(join(fixture.root,'scripts/game-sdk.d.ts'))},
    sdkVersion:pkg.sdkVersion, nativeEnvelope:pkg.runtime.native.version, objects:pkg.scene.objects.length};
});
const preservation = retainedRustAssertions();
const proof = preservation.proof.filter(p => ['shared_catalog_hot_ticks_release_cycles_and_device_generations', 'exported_neutral_scene_journey'].some(leaf => p.originId.endsWith('::'+leaf+'::1')));
assert(proof.every(p => p.beforeHash === p.afterHash));
const generatedFiles = {};
function walk(path) { for (const entry of readdirSync(path,{withFileTypes:true})) {
  assert(!entry.isSymbolicLink()); const file=join(path,entry.name);
  if(entry.isDirectory())walk(file);else generatedFiles[file]=digest(file);
}}
walk(config.output);
for (const [path, hash] of Object.entries(config.inputs)) assert.equal(digest(path), hash, path);
const report={identity:'r16-fresh-original-resource-scene-exports/1',status:'PASS_FRESH_CURRENT_SDK_RESOURCE_AND_SCENE_COMPILER_EXPORTS_ONLY',
  projects, generatedFiles, inputHashes:config.inputs, historicalProjectCopied:false,currentCompilerAdmissionObserved:true,proof,
  originalTestIdentities:preservation.originalTests,retainedMacroAssertions:preservation.retainedMacroAssertions,
  sourceBindingForPostR10Cases:'COMPLETE_CURRENT_1682_SOURCE_BUILD',formalAdmission:false,qualification:'NOT_RUN'};
writeFileSync(join(config.output,'producer-result.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:report.status,projects:projects.map(p=>({objects:p.objects,native:p.nativeEnvelope})),historicalProofBodies:proof.length}));
