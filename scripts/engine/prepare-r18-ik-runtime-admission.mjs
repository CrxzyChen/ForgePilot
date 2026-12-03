import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const buildPath=resolve(process.argv[2]),build=readJson(buildPath);
assert.equal(build.status,'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
for(const [p,h]of Object.entries(build.sourceHashes))assert.equal(hashFile(p),h,p);
const runtime=build.executables.find(x=>x.name==='game-runtime');assert(runtime);assert.equal(hashFile(runtime.path),runtime.sha256);
const base=resolve('artifacts/engine-functional/r18-ik-runtime-admission');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-'));
const parentProfile=resolve('docs/testing/R18-CURRENT-RELEASE-ADMISSION-v1.json');
const profile=readJson(parentProfile);
profile.build={path:buildPath,sha256:hashFile(buildPath)};
profile.currentCandidateScope='Current IK Release candidate, original component/reference and portable-source-isolation assertions. No window or numerical qualification.';
const profilePath=join(out,'profile.json');writeFileSync(profilePath,JSON.stringify(profile,null,2));
const parent=resolve('scripts/engine/check-r18-pose-decoder-ownership.mjs');let code=readFileSync(parent,'utf8');
code=code.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(_all,_quote,path)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(parent),path)).href));
const edits=[
 ["resolve('artifacts/engine-functional/r18-current-release/prepared-kyssva/current-release-game-runtime.exe')",JSON.stringify(runtime.path)],
 ["'896746bd4f5d66241c6e7f4b64ea9819215516e7a4594fcd3a70160b980837b7'",JSON.stringify(runtime.sha256)],
 ["resolve('artifacts/engine-functional/r18-pose-decoder-ownership')","resolve('artifacts/engine-functional/r18-ik-runtime-admission')"],
 ["baseline?'pose-decoder-ownership-before':'pose-decoder-ownership'","baseline?'current-ik-pose-default-before':'current-ik-pose-default'"],
 ['baseline?cases.slice(0,1):cases','cases.slice(2)'],
];
for(const[a,b]of edits){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
const driver=join(out,'default-pose.mjs');writeFileSync(driver,code);
const receipt={identity:'r18-ik-runtime-admission-preparation/1',status:'PREPARED_NOT_EXECUTED',build:{path:buildPath,sha256:hashFile(buildPath)},profile:profilePath,headlessActor:resolve('scripts/engine/check-r18-current-release-admission.mjs'),poseActor:driver,
 parent:{path:parent,sha256:hashFile(parent)},edits,originalPoseCase:'installed-release-runtime-default-decoder-and-public-reference-normal-retirement',
 unchangedDecoderControls:'Reuse the original source-level decoder/corruption cases; only its installed runtime candidate integration is rerun.',
 bindings:Object.fromEntries([process.argv[1],parent,parentProfile,profilePath,driver,buildPath,'docs/testing/R18-IK-CANDIDATE-INTEGRATION-v1.json'].map(p=>[resolve(p),hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'prepared.json'),JSON.stringify(receipt,null,2));
console.log(JSON.stringify({prepared:join(out,'prepared.json'),headlessActor:receipt.headlessActor,profile:profilePath,poseActor:driver}));
