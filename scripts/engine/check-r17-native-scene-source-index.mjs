import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const contract='docs/design/R17-NATIVE-SCENE-SOURCE-INDEX-v1.json';
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const modulePath=resolve('studio/compiler/native-scene-source-index.ts');
const load=()=>import(pathToFileURL(modulePath).href);
const fixture=readJson(fixturePath),inputs=[process.argv[1],contract,fixturePath,process.execPath,'studio/contracts/project.ts'];
const base=resolve('artifacts/engine-functional/r17-native-scene-source-index');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),observations=[];
const flush=()=>writeFileSync(raw,JSON.stringify({modulePresent:existsSync(modulePath),observations},null,2)+'\n');flush();
if(existsSync(modulePath))inputs.push(modulePath);
const seeds=fixture.presets.map(seed=>{const path='scenes/main.game.json',file=join(seed.root,path);assert.equal(hashFile(file),seed.sourceHashes[path]);inputs.push(file);return{preset:seed.preset,file,path,bytes:readFileSync(file)};});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const input=(selection=null)=>({selection,path:seeds[0].path,bytes:seeds[0].bytes});
const reject=(fn,code='NATIVE_SCENE_SOURCE_INVALID')=>assert.throws(fn,{code});
const cases=[{id:'three-real-source-fixtures',async run(){
 const m=await load();
 for(const seed of seeds){const before=hashFile(seed.file),index=m.buildNativeSceneSourceIndex([{selection:null,path:seed.path,bytes:seed.bytes}]);assert.deepEqual(index,{format:'native-scene-source-index/1',entries:[{selection:null,sceneId:JSON.parse(seed.bytes).id,path:seed.path,sourceSha256:digest(seed.bytes)}]});assert.deepEqual(m.parseNativeSceneSourceIndex(index),index);assert.equal(hashFile(seed.file),before);observations.push({preset:seed.preset,index});flush();}
 return{fixtures:3,sourceUnchanged:true};
}},{id:'catalog-aliases-and-selection-ownership',async run(){
 const m=await load(),entries=[input(),...Array.from({length:256},(_,i)=>input('scene:alias-'+String(i).padStart(3,'0')))];
 const index=m.buildNativeSceneSourceIndex(entries.toReversed());assert.equal(index.entries.length,257);assert.equal(index.entries[0].selection,null);assert.equal(index.entries[256].selection,'scene:alias-255');
 const sceneId=JSON.parse(seeds[0].bytes).id;assert.equal(m.findNativeSceneSource(index,'scene:alias-017',sceneId).path,seeds[0].path);
 const alternate=JSON.parse(seeds[0].bytes);alternate.name+=' alternate';const alternateBytes=Buffer.from(JSON.stringify(alternate));
 const distinct=m.buildNativeSceneSourceIndex([input(),{selection:'scene:alternate',path:'scenes/alternate.game.json',bytes:alternateBytes}]);
 assert.equal(m.findNativeSceneSource(distinct,null,sceneId).sourceSha256,digest(seeds[0].bytes));assert.equal(m.findNativeSceneSource(distinct,'scene:alternate',sceneId).sourceSha256,digest(alternateBytes));assert.equal(m.findNativeSceneSource(distinct,'scene:alternate',sceneId).path,'scenes/alternate.game.json');
 reject(()=>m.findNativeSceneSource(index,'scene:missing',sceneId),'NATIVE_SCENE_SOURCE_UNAVAILABLE');reject(()=>m.findNativeSceneSource(index,null,'scene:changed'),'NATIVE_SCENE_SOURCE_STALE');
 reject(()=>m.buildNativeSceneSourceIndex([input('scene:alias')]));reject(()=>m.buildNativeSceneSourceIndex([input(),input()]));reject(()=>m.buildNativeSceneSourceIndex([...entries,input('scene:extra')]),'NATIVE_SCENE_SOURCE_BUDGET');
 observations.push({id:'selectors',entries:257,aliasesPreserved:true,noFallback:true});flush();return{entries:257};
}},{id:'invalid-source-and-index-boundaries',async run(){
 const m=await load(),index=m.buildNativeSceneSourceIndex([input()]);let rejected=0;
 for(const path of ['', '../a.json','/a.json','C:/a.json','a\\b.json','a/./b.json','a//b.json','a\u0000b.json']){reject(()=>m.buildNativeSceneSourceIndex([{...input(),path}]));rejected++;}
 for(const bytes of [Buffer.from('{'),Buffer.from([255]),Buffer.from('{"schemaVersion":"unknown","id":"scene:main"}'),Buffer.from('{"schemaVersion":"2.0.0-alpha.1","id":"bad"}')]){reject(()=>m.buildNativeSceneSourceIndex([{...input(),bytes}]));rejected++;}
 for(const alter of [v=>v.format='unknown',v=>v.extra=true,v=>v.entries[0].extra=true,v=>v.entries[0].sourceSha256='0'.repeat(63),v=>v.entries[0].selection='bad',v=>v.entries[0].sceneId='bad',v=>v.entries.reverse().push({...v.entries[0]}),v=>v.entries[0].path='../escape']){const v=structuredClone(index);alter(v);reject(()=>m.parseNativeSceneSourceIndex(v));rejected++;}
 const aliases=m.buildNativeSceneSourceIndex([input(),input('scene:a'),input('scene:b')]);[aliases.entries[1],aliases.entries[2]]=[aliases.entries[2],aliases.entries[1]];reject(()=>m.parseNativeSceneSourceIndex(aliases));rejected++;
 reject(()=>m.buildNativeSceneSourceIndex(Array(1)));reject(()=>m.parseNativeSceneSourceIndex({format:index.format,entries:Array(1)}));rejected+=2;
 const max=readJson(contract).bounds.maxSceneSourceBytes,exact=Buffer.alloc(max,32);seeds[0].bytes.copy(exact);assert.equal(m.buildNativeSceneSourceIndex([{...input(),bytes:exact}]).entries[0].sourceSha256,digest(exact));
 reject(()=>m.buildNativeSceneSourceIndex([{...input(),bytes:Buffer.alloc(max+1,32)}]),'NATIVE_SCENE_SOURCE_BUDGET');rejected++;
 const budget=readJson(contract).bounds.maxIndexAdmissionChargeBytes,entry=index.entries[0],fixed=256+128+6*(entry.sceneId.length+64),length=Math.floor((budget-fixed)/6);const at=structuredClone(index);at.entries[0].path='a'.repeat(length);m.parseNativeSceneSourceIndex(at);at.entries[0].path+='a';reject(()=>m.parseNativeSceneSourceIndex(at),'NATIVE_SCENE_SOURCE_BUDGET');rejected++;
 observations.push({id:'boundaries',rejected,rawExactBytes:max,rawOverBytes:max+1});flush();return{rejected,rawExactBytes:max};
}},{id:'detached-metadata-and-no-implicit-source-fallback',async run(){
 const m=await load(),bytes=Buffer.from(seeds[0].bytes),index=m.buildNativeSceneSourceIndex([{selection:null,path:seeds[0].path,bytes}]);const before=structuredClone(index);bytes.fill(32);assert.deepEqual(index,before);
 const parsed=m.parseNativeSceneSourceIndex(index);parsed.entries[0].path='changed.json';assert.deepEqual(index,before);
 const found=m.findNativeSceneSource(index,null,index.entries[0].sceneId);found.path='changed.json';assert.deepEqual(index,before);
 reject(()=>m.findNativeSceneSource(index,'scene:missing',index.entries[0].sceneId),'NATIVE_SCENE_SOURCE_UNAVAILABLE');
 observations.push({id:'ownership',detached:true});flush();return{detached:true};
}}];
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','native-scene-source-index',process.argv.includes('--baseline')?'BASELINE':'COMPILER_HELPER_ONLY_UNWIRED',cases,inputs,()=>[raw]);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,qualification:'NOT_RUN'}));
