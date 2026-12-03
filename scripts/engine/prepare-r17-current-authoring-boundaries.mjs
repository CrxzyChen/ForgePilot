import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r17-current-authoring-closeout');
mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'boundaries-')),bindings={},derived=[],actors=[];
function bind(p,h=hashFile(p)){p=resolve(p);assert.equal(hashFile(p),h,p);bindings[p]=h;}
bind(process.argv[1]);
const mcpPath=resolve('artifacts/engine-functional/r17-current-candidate-functional/prepared-PfMzZ6/prepared.json');
bind(mcpPath);const mcp=readJson(mcpPath);
for(const[p,h]of Object.entries({...mcp.sources,...mcp.copied,...mcp.hashes}))bind(p,h);
const originalProfile=resolve('artifacts/engine-functional/r17-ordinary-approval-isolation/regressions-p9jeaaw2/authorization-profile.json');
bind(originalProfile);
const profilePath=join(out,'authorization-profile.json');
writeFileSync(profilePath,JSON.stringify({...readJson(originalProfile),preparedDelivery:mcpPath},null,2));bind(profilePath);
for(const[name,originalPath,args,expectedCases]of[
 ['authorization','artifacts/engine-functional/r17-ordinary-approval-isolation/regressions-p9jeaaw2/authorization.mjs',[],15],
 ['ordinaryApproval','scripts/engine/check-r17-ordinary-approval-isolation.mjs',[],30],
 ['lifetime','scripts/engine/check-r17-async-authoring-lifetime.mjs',[],9],
 ['recovery','scripts/engine/check-r17-source-recovery.ts',[resolve('artifacts/engine-functional/r17-authoring-fixture-v4/prepared-A3ze5i/fixture.json')],2],
]){
 const original=resolve(originalPath);bind(original);let source=readFileSync(original,'utf8');const edits=[],imports=[];
 if(name==='authorization'){
  const before=JSON.stringify(originalProfile),after=JSON.stringify(profilePath);
  assert.equal(source.split(before).length-1,1);source=source.replace(before,after);edits.push({before,after,count:1});
 }
 source=source.replace(/from (['"])(\.{1,2}\/[^'"]+)\1/gu,(all,quote,path)=>{
  const after='from '+JSON.stringify(pathToFileURL(resolve(dirname(original),path)).href);imports.push({before:all,after});return after;
 });
 const path=join(out,name+extname(original));writeFileSync(path,source);bind(path);
 derived.push({original,originalSha256:hashFile(original),path,sha256:hashFile(path),edits,imports});
 actors.push({name,path,args,expectedCases,computeDirectory:join(out,name+'-compute')});
}
const manifest={identity:'r17-current-authoring-boundaries/1',status:'FROZEN_BEFORE_EXECUTION',mcpPath,originalProfile,profilePath,bindings,derived,actors,
 reason:'Thirteen shared source dependencies changed since the previous approval/lifetime/recovery gates. Reexecute their original functional assertions, plus authorization using the current private MCP delivery. No benchmark or long window matrix.',
 nativeScope:'Original source-side authoring helper executables remain explicitly hash-bound by each actor; these source transaction checks do not run or qualify a gameplay world. Current native host/Player execution is supplied separately by the current candidate host and revision gates.',qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify({manifest:join(out,'manifest.json'),actors}));
