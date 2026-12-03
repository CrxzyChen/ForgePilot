import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createOriginalAnimationProjectionFixture} from './original-animation-projection-fixture.ts';
import {retainedRustAssertions} from './rust-preservation.ts';

const config=JSON.parse(readFileSync(process.argv[2],'utf8'));
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
for(const [p,h] of Object.entries(config.inputs))assert.equal(digest(p),h,p);
assert.equal(digest(config.runtimeExecutable),config.runtimeExecutableSha256);
const production=await createOriginalAnimationProjectionFixture(config.output,config);
const preservation=retainedRustAssertions();
const proof=preservation.proof.filter(p=>p.originId.endsWith('::ordinary_animation_clocks_project_identically_in_studio_and_player::1'));
assert.equal(proof.length,1);assert.equal(proof[0].beforeHash,proof[0].afterHash);
const generatedFiles={};
function walk(path){for(const entry of readdirSync(path,{withFileTypes:true})){assert(!entry.isSymbolicLink());const file=join(path,entry.name);if(entry.isDirectory())walk(file);else generatedFiles[file]=digest(file);}}
walk(config.output);
for(const [p,h] of Object.entries(config.inputs))assert.equal(digest(p),h,p);
const report={identity:'r16-fresh-original-animation-projection-projects/1',status:'PASS_FRESH_CURRENT_SDK_ANIMATION_PROJECTION_FIXTURE_ONLY',...production,
 generatedFiles,inputHashes:config.inputs,historicalProjectCopied:false,neutralResourcesIndividuallyCopied:true,
 currentCompilerAdmissionObserved:true,currentRuntimeSourceFramesObserved:true,proof,originalTestIdentities:preservation.originalTests,
 retainedMacroAssertions:preservation.retainedMacroAssertions,runtimeExecutable:config.runtimeExecutable,runtimeExecutableSha256:config.runtimeExecutableSha256,
 actualStudioElectronWindow:'NOT_RUN',controller3:'NOT_IMPLEMENTED_UNAVAILABLE',formalAdmission:false,qualification:'NOT_RUN'};
writeFileSync(join(config.output,'producer-result.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:report.status,projects:production.projects.length,neutralCopies:production.copies.length,originalBodyMacros:proof[0].assertions,runtimeActors:production.runtimeActors.map(a=>({pid:a.pid,materials:a.materials,pidAbsentAfterClose:a.pidAbsentAfterClose}))}));
