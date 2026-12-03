import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const contractPath=process.argv[2]!,spec=JSON.parse(readFileSync(contractPath,'utf8')),out=spec.out;
assert.equal(spec.status,'FROZEN_BEFORE_BUILD_OR_ACTORS');
const bindings=JSON.parse(readFileSync(join(out,'input-bindings.json'),'utf8'));
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
assert(!existsSync(join(out,'execution-start.json')),'ONE_SHOT_ALREADY_STARTED');
writeFileSync(join(out,'execution-start.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString(),contractSha256:hashFile(contractPath)}));
for(const run of spec.runs){let text=readFileSync(run.probe,'utf8');for(const e of [...run.edits].reverse()){assert.equal(text.split(e.after).length,2);text=text.replace(e.after,()=>e.before);}assert.equal(text,readFileSync(spec.originalProbe,'utf8').replaceAll('\r\n','\n'));cpSync(spec.sourceProject,run.root,{recursive:true});}
for(const arm of Object.values(spec.arms) as any[]){mkdirSync(arm.app,{recursive:true});for(const n of ['target','templates','schemas','third-party','assets'])symlinkSync(resolve(n),join(arm.app,n),'junction');}
const electron=createRequire(import.meta.url)('electron') as string;
const write=(name:string,value:unknown)=>writeFileSync(join(out,name+'.json'),JSON.stringify(value,null,2));
const artifacts=()=>{
 const files=readdirSync(out,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(out,f.name));
 for(const arm of Object.values(spec.arms) as any[]){files.push(...readdirSync(arm.buildRoot,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name)));for(const n of ['build.mjs','build-process.json','loads.json'])if(existsSync(join(arm.app,'..',n)))files.push(join(arm.app,'..',n));}
 for(const run of spec.runs)files.push(...readdirSync(run.out,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(run.out,f.name)));
 return [...new Set(files)];
};
let buildAdmitted=false;
const cases=[{id:'two-fresh-full-Studio-builds-main-source-diff-exactly-two-modules',run(){
 const maps:Record<string,Map<string,string>>={};
 for(const a of ['B','C']){
  const arm=spec.arms[a],r=spawnSync(process.execPath,[arm.build],{env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:arm.buildRoot},encoding:'utf8',windowsHide:true,timeout:300000,maxBuffer:8*1024*1024});
  writeFileSync(join(out,a,'build-process.json'),JSON.stringify({exit:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2));assert.equal(r.status,0,r.stderr);assert(!r.error);assert(existsSync(join(arm.buildRoot,'main/main.js')));
  if(a==='B'){const loads=JSON.parse(readFileSync(join(out,a,'loads.json'),'utf8'));assert.deepEqual([...new Set(loads.map((v:any)=>v.path))].sort(),spec.sources.map((s:any)=>s.before).sort());}
  maps[a]=new Map();
  for(const f of readdirSync(join(arm.buildRoot,'main'),{withFileTypes:true})){if(!f.isFile()||!f.name.endsWith('.map'))continue;const m=JSON.parse(readFileSync(join(arm.buildRoot,'main',f.name),'utf8'));for(let i=0;i<m.sources.length;i++){const key=resolve(join(arm.buildRoot,'main'),m.sources[i]).replaceAll('\\','/').toLowerCase();const prior=maps[a].get(key);if(prior!==undefined)assert.equal(prior,m.sourcesContent[i],key);maps[a].set(key,m.sourcesContent[i]);}}
  for(const s of spec.sources)assert.equal(maps[a].get(s.source.replaceAll('\\','/').toLowerCase()),readFileSync(a==='B'?s.before:s.source,'utf8'),'Exact main source inclusion: '+s.source);
 }
 assert.deepEqual([...maps.B.keys()].sort(),[...maps.C.keys()].sort());const changed=[...maps.B.keys()].filter(k=>maps.B.get(k)!==maps.C.get(k));assert.deepEqual(changed.sort(),spec.sources.map((s:any)=>s.source.replaceAll('\\','/').toLowerCase()).sort());
 write('build-admission',{status:'PASS',mappedMainSources:maps.B.size,differentSources:changed,sourceMapsVerifiedBeforeActors:true});buildAdmitted=true;return{mappedMainSources:maps.B.size,changed};
}},...spec.runs.map((run:any)=>({id:'independent-parent-'+(run.index+1)+'-'+run.arm+'-original-three-cycles-and-main-allocation',async run(){
 assert(buildAdmitted,'ACTORS_REQUIRE_BOTH_BUILDS_ADMITTED');const syntax=spawnSync(process.execPath,['--check',run.probe],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
 const child=spawn(electron,[run.probe],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr=(stderr+b).slice(-200000));
 const timer=setTimeout(()=>{timedOut=true;child.kill();},240000);const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
 writeFileSync(join(run.out,'process.json'),JSON.stringify({pid:child.pid,exit,timedOut,stdout,stderr},null,2));
 const records=reconstructLifecycleRecords(run.out),raw=JSON.parse(readFileSync(join(run.out,'workbench-result.json'),'utf8'));assert.equal(exit,0,JSON.stringify(raw));assert(!timedOut);assert.equal(raw.status,'PASS');assert.deepEqual(raw.errors,[]);assert.equal(raw.cycles,3);assert.equal(records.cycles,3);assert.equal(records.observations,7);
 const start=JSON.parse(readFileSync(join(run.out,'sampling-start.json'),'utf8')),end=JSON.parse(readFileSync(join(run.out,'main-profile.json'),'utf8'));assert.equal(start.afterCycle,0);assert.equal(end.afterCycle,2);assert(start.completed<end.started);assert(end.reply.profile.samples.length>0);
 return{arm:run.arm,out:run.out,pid:child.pid,records,sampledCycles:[1,2],qualification:'NOT_RUN'};
}}))];
await runEngineGate('R16',spec.identity,'ui-main-allocation-pair','CURRENT_FULL_STUDIO_MAIN_ALLOCATION_DIAGNOSTIC_NOT_RSS',cases,[process.argv[1]!,contractPath,join(out,'input-bindings.json'),...Object.keys(bindings),electron],artifacts);
