import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from './evidence.ts';

const parent=resolve('scripts/engine/prepare-r18-current-studio-phases.mjs');
let code=readFileSync(parent,'utf8');
const root=resolve('artifacts/engine-functional/r18-post-reuse-studio-phases');mkdirSync(root,{recursive:true});
const out=mkdtempSync(join(root,'generator-')),edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("import {hashFile} from './evidence.ts';",'import {hashFile} from '+JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)+';');
replace("docs/testing/R18-CURRENT-STUDIO-PHASES-v1.json","docs/testing/R18-POST-REUSE-STUDIO-PHASES-v1.json");
const start=code.indexOf('const repairPath=resolve(profile.repair)'),end=code.indexOf('const originalProfile=',start);
assert(start>0&&end>start);
const header=String.raw`const expected=new Map(Object.entries(prior.sourceHashes).map(([p,h])=>[resolve(p),h]));
const originalBindings={},reviewedChanges=[];
for(const repair of profile.repairs){
 const repairPath=resolve(repair),report=readJson(repairPath);assert(report.status.startsWith('PASS_'));
 originalBindings[repairPath]=hashFile(repairPath);
 for(const row of report.sourceEpochs){
  const path=resolve(row.path??row.source);
  if(row.before.status==='ABSENT')assert(!expected.has(path),path);
  else {assert.equal(hashFile(row.before.path),row.before.sha256);assert.equal(expected.get(path),row.before.sha256,path);originalBindings[row.before.path]=row.before.sha256;}
  assert.equal(hashFile(row.after.path),row.after.sha256);originalBindings[row.after.path]=row.after.sha256;
  expected.set(path,row.after.sha256);reviewedChanges.push({path,before:row.before,after:row.after,review:repairPath});
 }
}
for(const[p,h]of expected){assert.equal(hashFile(p),h,p);originalBindings[p]=h;}
for(const[p,h]of Object.entries(prior.artifactHashes)){assert.equal(hashFile(p),h,p);originalBindings[p]=h;}
for(const p of[priorPath,profilePath,profile.baseline,resolve('scripts/engine/prepare-r18-post-reuse-studio-phases.mjs')])originalBindings[p]=hashFile(p);
`;
edits.push({before:code.slice(start,end),after:header});code=code.slice(0,start)+header+code.slice(end);
code=code.replaceAll('artifacts/engine-functional/r18-current-studio-phases','artifacts/engine-functional/r18-post-reuse-studio-phases')
 .replaceAll('r18-current-studio-phase-diagnostic/1','r18-post-reuse-studio-phase-diagnostic/1');
const driver=join(out,'prepare.mjs');writeFileSync(driver,code);
writeFileSync(join(out,'generation.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),driver,driverSha256:hashFile(driver),edits,rootAndIdentitySubstitutions:true},null,2));
execFileSync(process.execPath,[driver],{stdio:'inherit',windowsHide:true});
