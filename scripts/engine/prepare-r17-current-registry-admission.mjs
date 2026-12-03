import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const contractPath=resolve('docs/testing/R17-CURRENT-REGISTRY-ADMISSION-v1.json'),contract=readJson(contractPath);
const buildPath=resolve(contract.nativeBuild),build=readJson(buildPath);
assert.equal(build.status,'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
for(const[p,h]of Object.entries({...build.sourceHashes,...build.protectedHashes}))assert.equal(hashFile(p),h,p);
const native=Object.fromEntries(build.executables.map(row=>{assert.equal(hashFile(row.path),row.sha256);return[row.name,row.path];}));
const base=resolve('artifacts/engine-functional/r17-current-registry-admission');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),actors=[];
for(const[index,path]of contract.actors.entries()){
 const original=resolve(path);let source=readFileSync(original,'utf8');const edits=[];
 function replace(before,after,expected){const count=source.split(before).length-1;assert.equal(count,expected,before);source=source.replaceAll(before,after);edits.push({before,after,count});}
 if(index===0)replace("'artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json'",JSON.stringify(buildPath),1);
 for(const[name,binary]of Object.entries(native)){
  const before="'target/debug/"+name+".exe'",count=source.split(before).length-1;
  if(count)replace(before,JSON.stringify(binary),count);
 }
 source=source.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(_all,_quote,path)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(original),path)).href));
 const actor=join(out,index+'.mjs');writeFileSync(actor,source);
 actors.push({original:{path:original,sha256:hashFile(original)},actor:{path:actor,sha256:hashFile(actor)},edits,expectedCases:contract.expectedCases[index]});
}
const record={identity:contract.identity,status:'PREPARED_NOT_EXECUTED',contract:{path:contractPath,sha256:hashFile(contractPath)},build:{path:buildPath,sha256:hashFile(buildPath)},actors,bindings:Object.fromEntries([process.argv[1],contractPath,buildPath,...contract.actors,...actors.map(a=>a.actor.path)].map(p=>[resolve(p),hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'manifest.json'),JSON.stringify(record,null,2));
console.log(JSON.stringify({manifest:join(out,'manifest.json'),actors:actors.map(a=>a.actor.path)}));
