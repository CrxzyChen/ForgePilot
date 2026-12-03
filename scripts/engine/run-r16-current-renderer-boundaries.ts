import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {hashFile,runEngineGate} from './evidence.ts';
import {reconstructLifecycleRecords} from './lifecycle-record-writes.ts';

const spec=JSON.parse(readFileSync(process.argv[2]!,'utf8')),out=spec.out,actor=spec.actor;
assert.equal(spec.status,'FROZEN_BEFORE_STUDIO_ACTOR');
const bindings=JSON.parse(readFileSync(join(out,'input-bindings.json'),'utf8'));
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
assert(!existsSync(join(out,'execution-start.json')),'ONE_SHOT_ALREADY_STARTED');
writeFileSync(join(out,'execution-start.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString(),contractSha256:hashFile(process.argv[2]!)}));
let restored=readFileSync(spec.probe,'utf8');
for(const e of [...spec.edits].reverse()){assert.equal(restored.split(e.after).length,2);restored=restored.replace(e.after,()=>e.before);}
assert.equal(restored,readFileSync(spec.originalProbe,'utf8').replaceAll('\r\n','\n'));
assert(!/HeapProfiler|Tracing[.]|collectGarbage|max-semi-space-size/.test(readFileSync(spec.probe,'utf8')));
cpSync(spec.sourceProject,spec.project,{recursive:true});
const electron=createRequire(import.meta.url)('electron') as string;
const files=()=>[...readdirSync(out,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(out,f.name)),...readdirSync(actor,{withFileTypes:true}).filter(f=>f.isFile()).map(f=>join(actor,f.name))];
const result=await runEngineGate('R16',spec.identity,'current-renderer-boundaries','NATURAL_CURRENT_RENDERER_PRECISION_DIAGNOSTIC_NOT_QUALIFICATION',[{id:'default-startup-original-thirty-nine-full-cycles-and-precision-reads',async run(){
 const syntax=spawnSync(process.execPath,['--check',spec.probe],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const k of Object.keys(env))if(k.startsWith('AIGAME_STUDIO_')&&k.includes('GATE'))delete env[k];
 const args=[spec.probe];writeFileSync(join(actor,'launch.json'),JSON.stringify({args,at:new Date().toISOString(),productChanged:false,configurationChanged:false}));
 const child=spawn(electron,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;
 child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr=(stderr+b).slice(-200000));
 const timer=setTimeout(()=>{timedOut=true;child.kill();},1200000);
 const exit=await new Promise<number|null>((yes,no)=>{child.on('close',yes);child.on('error',no);}).finally(()=>clearTimeout(timer));
 writeFileSync(join(actor,'process.json'),JSON.stringify({pid:child.pid,exit,timedOut,stdout,stderr},null,2));
 const records=reconstructLifecycleRecords(actor),raw=JSON.parse(readFileSync(join(actor,'workbench-result.json'),'utf8'));
 assert.equal(exit,0,JSON.stringify(raw));assert(!timedOut);assert.equal(raw.status,'PASS');assert.deepEqual(raw.errors,[]);assert.equal(raw.cycles,39);assert.equal(records.cycles,39);assert.equal(records.observations,79);
 const cycles=JSON.parse(readFileSync(join(actor,'cycles.json'),'utf8')),precise=JSON.parse(readFileSync(join(actor,'precise-closed.json'),'utf8')),observations=JSON.parse(readFileSync(join(actor,'process-observations.json'),'utf8'));
 assert.equal(precise.length,39);assert.equal(JSON.parse(readFileSync(join(actor,'startup.json'),'utf8')).jsFlags,'');
 for(const[i,c]of cycles.entries()){
  assert.equal(c.cycle,i);assert.equal(c.completedFrames,120);assert.equal(c.frames.length,120);assert.equal(new Set(c.frames.map((f:any)=>f.captureSha256)).size,120);assert(c.committedTicks>=120);assert(c.closeMs<=2000);
  assert.equal(c.audioReady.decodes,4);assert.equal(c.audioReady.resourceRequests,(i+1)*4);assert.equal(c.audioReady.wavHashes,(i+1)*8);assert.equal(c.audioClosed.starts,(i+1)*32);assert.equal(c.audioClosed.stops,(i+1)*32);assert.deepEqual(c.audioClosed.contexts,[]);assert.equal(c.audioClosed.liveCursors,0);assert.deepEqual(c.retiredObserver,{width:0,height:0});
  const p=precise[i];assert.equal(p.cycle,i);assert(p.completedAt>=p.startedAt);assert.equal(p.forcedGc,false);assert.equal(p.sampling,false);assert.equal(p.tracing,false);
  for(const k of ['usedSize','totalSize','embedderHeapUsedSize','backingStorageSize'])assert(Number.isFinite(p.heap[k])&&p.heap[k]>=0,k);
  for(const k of ['documents','nodes','jsEventListeners'])assert(Number.isSafeInteger(p.dom[k])&&p.dom[k]>=0,k);
  const boundary=observations.find((o:any)=>o.label==='after-close-'+i);assert(boundary);assert(p.startedAt>=boundary.attempts.at(-1).completedAt,'Precision read must follow the original closed process sample');
 }
 return{actor,cycles:39,frames:4680,ticks:cycles.reduce((n:number,c:any)=>n+c.committedTicks,0),audioPairs:1248,precisionReads:40,records,qualification:'NOT_RUN'};
}}],[process.argv[1]!,process.argv[2]!,join(out,'input-bindings.json'),...Object.keys(bindings),electron],files);
writeFileSync(join(out,'collection-receipt.json'),JSON.stringify({receipt:join(result.output,'result.json'),status:result.report.status},null,2));
