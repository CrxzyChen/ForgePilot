import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createOriginalSceneSwitchFixture, createOriginalExportedSaveFixture, createOriginalSceneResourceFixture, createOriginalUiExportFixture } from './original-export-project-fixtures.ts';
import { assertGameSdkProject } from '../../studio/compiler/game-sdk-contract.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [path, hash] of Object.entries(config.inputs)) assert.equal(digest(path), hash, path);
const constructors = [createOriginalSceneSwitchFixture, createOriginalExportedSaveFixture, createOriginalSceneResourceFixture, createOriginalUiExportFixture];
const projects = constructors.map((construct,index) => {
  const parent=join(config.output,'project-'+index);mkdirSync(parent);
  const fixture=construct(parent);
  assertGameSdkProject(fixture.root);
  const project=JSON.parse(readFileSync(join(fixture.root,'project.aigame.json'),'utf8'));
  assert(project.templates.some(t=>t.id==='core:game-sdk'&&t.version==='2.0.0-preview.10'));
  assert.equal(digest(join(fixture.root,'scripts/game-sdk.d.ts')),digest('sdk/game-sdk/game-sdk.d.ts'));
  const pkg=JSON.parse(readFileSync(fixture.packagePath,'utf8'));
  assert.equal(pkg.schemaVersion,'3.0.0');assert.equal(pkg.sdkVersion,'game-sdk/2');
  assert.equal(Object.keys(pkg.runtime.native.scene_catalog).length,index===0||index===2?2:1);
  if(index===0)assert.equal(pkg.runtime.native.scene_catalog['fixture:second'].scene.id,'fixture:second');
  if(index===1)assert.equal(pkg.runtime.native.scene_catalog['fixture:checkpoint'].scene.id,'fixture:target');
  if(index===2){assert.deepEqual(pkg.runtime.native.resources.map(r=>r.id).sort(),['fixture:a-mesh','fixture:shared']);assert.deepEqual(pkg.runtime.native.scene_catalog['fixture:b'].native.resources.map(r=>r.id).sort(),['fixture:b-mesh','fixture:shared']);}
  if(index===3)assert.equal(pkg.runtime.native.scene_catalog['scene:next'].native.ui.documents.length,1);
  return {root:fixture.root,package:fixture.packagePath,expectedText:fixture.expectedText??null,
    installedTemplates:project.templates,installedSdkDeclaration:{path:join(fixture.root,'scripts/game-sdk.d.ts'),sha256:digest(join(fixture.root,'scripts/game-sdk.d.ts'))},
    manifestVersion:JSON.parse(readFileSync(join(fixture.root,'scripts/runtime.json'),'utf8')).version,sdkVersion:pkg.sdkVersion,nativeEnvelope:pkg.runtime.native.version};
});
const preservation=retainedRustAssertions();
const leaves=['player_scenes_exported_package_actor','exported_scene_save_actor','native_scene_resource_commit_cancels_and_retains_across_100_switches','ordinary_export_opens_without_source_checkout'];
const proof=preservation.proof.filter(p=>leaves.some(leaf=>p.originId.endsWith('::'+leaf+'::1')));
assert.equal(proof.length,4);assert(proof.every(p=>p.beforeHash===p.afterHash));
const generatedFiles={};
function walk(path){for(const entry of readdirSync(path,{withFileTypes:true})){assert(!entry.isSymbolicLink());const file=join(path,entry.name);if(entry.isDirectory())walk(file);else generatedFiles[file]=digest(file);}}
walk(config.output);
for (const [path, hash] of Object.entries(config.inputs)) assert.equal(digest(path), hash, path);
const report={identity:'r16-fresh-original-export-projects/1',status:'PASS_FRESH_CURRENT_SDK_SCENE_SAVE_RESOURCE_UI_COMPILER_EXPORTS_ONLY',
  projects,generatedFiles,inputHashes:config.inputs,historicalProjectCopied:false,currentCompilerAdmissionObserved:true,proof,
  originalTestIdentities:preservation.originalTests,retainedMacroAssertions:preservation.retainedMacroAssertions,formalAdmission:false,qualification:'NOT_RUN'};
writeFileSync(join(config.output,'producer-result.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:report.status,projects:projects.map(p=>({manifest:p.manifestVersion,native:p.nativeEnvelope})),historicalProofBodies:proof.length,macroAssertions:proof.reduce((n,p)=>n+p.assertions,0)}));
