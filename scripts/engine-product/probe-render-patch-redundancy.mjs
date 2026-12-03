import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeRenderEncoder } from '../../studio/presentation/native-render-bridge.ts';
import { hashFile } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-RENDER-PATCH-REDUNDANCY.json';
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-b6EPJn/prepared.json',prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
const origin=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-b6EPJn/fixture/mixed');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-patch-probe-')),root=join(out,'fixture');cpSync(origin,root,{recursive:true});
const executable=resolve('target/debug/game-runtime.exe'),deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const hashes=Object.fromEntries([...Object.keys(deps.metafile.inputs),contract,preparedPath,executable].map(p=>[p,hashFile(p)]));
for(const[p,h]of Object.entries(prepared.projectHashes)){assert.equal(hashFile(p),h);hashes[p]=h;}
const rows=[],files=[],fields={};let session,previous,exit;
try{
 session=await NativeProjectSession.open(root,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
 const encoder=new NativeRenderEncoder();
 for(let i=0;i<=32;i++){
  if(i)assert.equal((await session.advance([[]])).failure,null);
  const payload=session.renderSnapshot(1,i).payload,patch=encoder.encode(payload);assert(patch);
  const old=new Map(previous?.drawables.map(d=>[d.id,d])??[]);let equalEntries=0,changedBytes=0;
  for(const entry of patch.drawables.changed){const prior=old.get(entry.id);changedBytes+=Buffer.byteLength(JSON.stringify(entry));if(!prior)continue;
   if(JSON.stringify(prior)===JSON.stringify(entry))equalEntries++;
   for(const[key,value]of Object.entries(entry)){const field=fields[key]??={seen:0,sameIdentity:0,sameValue:0,equalNestedBytes:0};field.seen++;if(Object.is(value,prior[key]))field.sameIdentity++;if(JSON.stringify(value)===JSON.stringify(prior[key])){field.sameValue++;if(value&&typeof value==='object')field.equalNestedBytes+=Buffer.byteLength(JSON.stringify(value));}}
  }
  rows.push({tick:session.tick,drawables:payload.drawables.length,changed:patch.drawables.changed.length,equalEntries,changedBytes,cameras:patch.cameras.changed.length,lights:patch.lights.changed.length,resources:patch.resources.changed.length,work:session.renderWork});
  if([0,1,32].includes(i)){const path=join(out,'frame-'+i+'.json');writeFileSync(path,JSON.stringify({tick:session.tick,payload}));files.push(path);}
  previous=payload;
 }
}finally{if(session){await session.close();exit=session.transportResidency;assert(Object.values(exit).every(v=>v===0));}}
for(const file of files)hashes[file]=hashFile(file);
for(const[p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
const result={identity:'n08-render-patch-redundancy/1',status:'COLLECTED_WORK_ONLY',qualification:'NOT_RUN',root,rows,fields,exit,hashes};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(result,null,2));console.log(JSON.stringify({path,first:rows.slice(0,3),last:rows.at(-1),fields}));
