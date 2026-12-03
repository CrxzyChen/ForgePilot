import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const contractPath=process.argv[2]!,spec=JSON.parse(readFileSync(contractPath,'utf8')),out=spec.out;
assert.equal(spec.status,'FROZEN_BEFORE_BUILD_OR_WINDOW');
const bindings=JSON.parse(readFileSync(join(out,'input-bindings.json'),'utf8'));
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
assert(!existsSync(join(out,'continuation-start.json')),'PRIVATE_ONE_SHOT_ALREADY_STARTED');
writeFileSync(join(out,'continuation-start.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString(),contractSha256:hashFile(contractPath)}));
let probe=readFileSync(spec.probe,'utf8');
for(const e of [...spec.probeEdits].reverse()){assert.equal(probe.split(e.after).length,2);probe=probe.replace(e.after,()=>e.before);}
assert.equal(probe,readFileSync(spec.originalProbe,'utf8').replaceAll('\r\n','\n'));
assert(existsSync(spec.root),'Original isolated fixture missing');
// Exact prior isolated build and fixture; no application rerun occurred before this continuation.
const electron=createRequire(import.meta.url)('electron') as string;
const artifactFiles=()=>[...readdirSync(out,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(out,f.name)),...readdirSync(spec.buildRoot,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name))];
await runEngineGate('R16',spec.identity,'ui-json-workbench','PRIVATE_CURRENT_WORKBENCH_CANDIDATE_FUNCTIONAL_NOT_RSS',[
 {id:'exact-current-private-build-reuse-after-zero-window-failure',run(){const r=JSON.parse(readFileSync(join(out,'build-process.json'),'utf8'));assert.equal(r.exit,0);assert(existsSync(join(spec.buildRoot,'main/main.js')));return{buildRoot:spec.buildRoot,originalBuildExit:r.exit,earlierWindowActors:0,productChanged:false};}},
 {id:'three-original-complete-Workbench-UI200-audio32-cycles-and-retirements',async run(){
  assert(existsSync(join(spec.buildRoot,'main/main.js')),'BUILD_REQUIRED');
  const syntax=spawnSync(process.execPath,['--check',spec.probe],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
  const child=spawn(electron,[spec.probe],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;
  child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-200000);});
  const timer=setTimeout(()=>{timedOut=true;child.kill();},240000);
  const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,timedOut,stdout,stderr},null,2));
  const records=reconstructLifecycleRecords(out),raw=JSON.parse(readFileSync(join(out,'workbench-result.json'),'utf8'));
  assert.equal(exit,0,JSON.stringify(raw));assert(!timedOut);assert.equal(raw.status,'PASS');assert.deepEqual(raw.errors,[]);assert.equal(raw.cycles,3);
  assert.equal(records.cycles,3);assert.equal(records.observations,7);
  const cycles=JSON.parse(readFileSync(join(out,'cycles.json'),'utf8'));
  for(const[c,row]of cycles.entries()){
   assert.equal(row.cycle,c);assert.equal(row.completedFrames,120);assert.equal(row.frames.length,120);assert.equal(new Set(row.frames.map((f:{captureSha256:string})=>f.captureSha256)).size,120);
   assert.equal(row.audioReady.decodes,4);assert.equal(row.audioReady.resourceRequests,(c+1)*4);assert.equal(row.audioReady.wavHashes,(c+1)*8);
   assert.equal(row.audioClosed.starts,(c+1)*32);assert.equal(row.audioClosed.stops,(c+1)*32);assert.deepEqual(row.audioClosed.contexts,[]);assert.equal(row.audioClosed.liveCursors,0);
  }
  return{receipt:join(out,'workbench-result.json'),out,cycles:3,frames:360,audioPairs:96,records,qualification:'NOT_RUN'};
 }}
],[process.argv[1]!,...Object.keys(bindings),join(out,'input-bindings.json'),electron,'scripts/engine/lifecycle-record-writes.ts'],artifactFiles);
