import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const parentPath=resolve(process.argv[2]),parent=readJson(parentPath),gatePath=resolve(process.argv[3]),gate=readJson(gatePath);
assert.equal(gate.status,'PASS');assert.equal(gate.cases.length,4);assert.deepEqual(gate.failures,[]);assert.deepEqual(gate.skips,[]);
const build=readJson(parent.build),native=Object.fromEntries(build.executables.map(b=>[b.name,b.path]));
const base=resolve('artifacts/engine-functional/r17-current-diagnostic-delivery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'tail-')),bindings={},derived=[],actors=[];
function bind(p,h=hashFile(p)){p=resolve(p);assert.equal(hashFile(p),h,p);bindings[p]=h;}
for(const p of[process.argv[1],parentPath,gatePath,parent.build])bind(p);
for(const[p,h]of Object.entries({...gate.hashes,...gate.artifactHashes}))bind(p,h);
const coldOriginal=resolve('docs/testing/R17-CURRENT-COLD-BUILD-FUNCTIONAL-v1.json');bind(coldOriginal);
const coldProfile=join(out,'cold-profile.json');writeFileSync(coldProfile,JSON.stringify({...readJson(coldOriginal),preparedDelivery:parent.prepared,buildPhaseGate:gatePath},null,2));bind(coldProfile);
const tickFixture=resolve('artifacts/engine-functional/r17-authoring-fixture-v4/prepared-A3ze5i/fixture.json');bind(tickFixture);
for(const[name,file,args,expectedCases]of[['cold','check-r17-current-cold-build-functional.mjs',[],3],['ticks','check-r17-control-tick-separation-v3.ts',[tickFixture],2]]){
 const original=resolve('scripts/engine',file);bind(original);let source=readFileSync(original,'utf8');const edits=[],imports=[];
 const candidates=Object.entries(native).map(([n,p])=>["'target/debug/"+n+".exe'",JSON.stringify(p)]);
 if(name==='cold')candidates.push(["'docs/testing/R17-CURRENT-COLD-BUILD-FUNCTIONAL-v1.json'",JSON.stringify(coldProfile)]);
 for(const[before,after]of candidates){const count=source.split(before).length-1;if(count){source=source.replaceAll(before,after);edits.push({before,after,count});}}
 source=source.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(all,quote,path)=>{
  let target=resolve(dirname(original),path);if(path==='./r17-cold-build-client.mjs')target=parent.derived.find(d=>d.original===target).path;
  const after='from '+JSON.stringify(pathToFileURL(target).href);imports.push({before:all,after});return after;
 });
 const path=join(out,name+(name==='ticks'?'.ts':'.mjs'));writeFileSync(path,source);bind(path);
 derived.push({original,originalSha256:hashFile(original),path,sha256:hashFile(path),edits,imports});actors.push({name,path,args,expectedCases,computeDirectory:join(out,name+'-compute')});
}
const manifest={identity:'r17-current-diagnostic-delivery-tail/1',status:'FROZEN_BEFORE_EXECUTION',parent:parentPath,build:parent.build,prepared:parent.prepared,coldOriginal,coldProfile,tickFixture,gate:gatePath,derived,actors,bindings,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify({manifest:join(out,'manifest.json'),actors}));
